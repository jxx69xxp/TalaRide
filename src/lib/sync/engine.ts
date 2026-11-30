'use client'
import { useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { TalaDb } from '@/lib/local/db'
import { toSnake } from './case'
import { ChangeRejected, isRejection, pushOutbox, type ApplyFn } from './push'
import { pullAll, TableMissing, type FetchSince } from './pull'
import { uploadPendingBlobs } from './uploads'

const PAGE = 1000

export const supabaseApply = (supabase: SupabaseClient): ApplyFn => async (table, row, baseVersion, opId) => {
  const { data, error } = await supabase.rpc('apply_change', {
    p_table: table, p_row: toSnake(row), p_base_version: baseVersion, p_op_id: opId,
  })
  if (error) throw isRejection(error.code) ? new ChangeRejected(error.message, error.code) : new Error(error.message)
  return data
}

export const supabaseUpload = (supabase: SupabaseClient) => async (path: string, blob: Blob): Promise<void> => {
  const { error } = await supabase.storage.from('attachments').upload(path, blob, { upsert: true, contentType: blob.type || undefined })
  if (error) throw new Error(error.message)
}

export const supabaseFetchSince = (supabase: SupabaseClient): FetchSince => async (table, cursor) => {
  const out: any[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('*')
    if (cursor) q = q.gte('updated_at', cursor)
    const { data, error } = await q.order('updated_at').order('id').range(from, from + PAGE - 1)
    if (error) throw ['PGRST205', '42P01'].includes(error.code) ? new TableMissing(error.message) : new Error(error.message)
    out.push(...data)
    if (data.length < PAGE) return out
  }
}

// Module state: one active db per tab (set by startSync), read by useSyncStatus.
let current: { db: TalaDb; run: () => Promise<void> } | null = null
const dbListeners = new Set<() => void>()
const setCurrent = (c: typeof current) => {
  current = c
  dbListeners.forEach((l) => l())
}
let debounce: ReturnType<typeof setTimeout> | undefined

// Per-device "work offline" switch: when on, sync is paused and edits wait in the outbox.
const OFFLINE_KEY = 'talaride:workOffline'
const MODE_EVENT = 'talaride-mode'
export const isWorkOffline = (): boolean => {
  try { return localStorage.getItem(OFFLINE_KEY) === '1' } catch { return false }
}
export const setWorkOffline = (on: boolean): void => {
  try {
    if (on) localStorage.setItem(OFFLINE_KEY, '1')
    else localStorage.removeItem(OFFLINE_KEY)
  } catch {}
  window.dispatchEvent(new Event(MODE_EVENT))
  if (!on) void current?.run()
}

export const startSync = (db: TalaDb, supabase: SupabaseClient): (() => void) => {
  const apply = supabaseApply(supabase)
  const fetchSince = supabaseFetchSince(supabase)
  const upload = supabaseUpload(supabase)
  let running: Promise<void> | null = null
  let again = false
  let stopped = false
  const isStopped = () => stopped

  const once = async () => {
    if (stopped) return
    try {
      const r = await pushOutbox(db, apply, isStopped)
      if (stopped) return
      if (r.failed) throw new Error((await db.outbox.orderBy('seq').first())?.lastError ?? 'push failed')
      await uploadPendingBlobs(db, upload)
      if (stopped) return
      await pullAll(db, fetchSince, isStopped)
      if (stopped) return
      await db.meta.bulkPut([{ k: 'lastSyncAt', v: new Date().toISOString() }, { k: 'lastError', v: null }])
    } catch (err) {
      if (!stopped) await db.meta.put({ k: 'lastError', v: (err as Error)?.message ?? String(err) })
    }
  }

  // Engines in other tabs (or a StrictMode double start) share this IndexedDB: serialize runs across them.
  const locked = async (): Promise<void> => {
    if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request(`talaride-sync:${db.name}`, once)
    else await once()
  }

  // One run at a time; triggers during a run collapse into exactly one follow-up run.
  const run = (): Promise<void> => {
    if (stopped) return Promise.resolve()
    if (running) {
      again = true
      return running
    }
    if ((typeof navigator !== 'undefined' && !navigator.onLine) || isWorkOffline()) return Promise.resolve()
    running = locked().finally(() => {
      running = null
      if (again && !stopped) {
        again = false
        void run()
      }
    })
    return running
  }

  const onVisible = () => document.visibilityState === 'visible' && void run()
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', onVisible)
  setCurrent({ db, run })
  void run()

  return () => {
    stopped = true
    window.removeEventListener('online', run)
    document.removeEventListener('visibilitychange', onVisible)
    clearTimeout(debounce)
    if (current?.db === db) setCurrent(null)
  }
}

/** Ask for a sync soon (debounced 1 s); call after local writes. */
export const requestSync = (): void => {
  clearTimeout(debounce)
  debounce = setTimeout(() => void current?.run(), 1000)
}

/** Sync right now (e.g. a "Sync now" button). */
export const syncNow = (): Promise<void> => current?.run() ?? Promise.resolve()

const subscribeDb = (l: () => void) => {
  dbListeners.add(l)
  return () => dbListeners.delete(l)
}
const subscribeOnline = (l: () => void) => {
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  window.addEventListener(MODE_EVENT, l)
  return () => {
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
    window.removeEventListener(MODE_EVENT, l)
  }
}

const IDLE = { pending: 0, conflicts: 0, lastSyncAt: null as string | null, error: null as string | null }

export const useSyncStatus = (): { online: boolean; workOffline: boolean; pending: number; lastSyncAt: string | null; error: string | null; conflicts: number } => {
  const db = useSyncExternalStore(subscribeDb, () => current?.db ?? null, () => null)
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
  const workOffline = useSyncExternalStore(subscribeOnline, isWorkOffline, () => false)
  const s = useLiveQuery(
    async () => {
      if (!db) return IDLE
      const [pending, conflicts, last, err] = await Promise.all([
        db.outbox.count(), db.conflicts.count(), db.meta.get('lastSyncAt'), db.meta.get('lastError'),
      ])
      return { pending, conflicts, lastSyncAt: (last?.v as string) ?? null, error: (err?.v as string) ?? null }
    },
    [db],
    IDLE,
  )
  return { online, workOffline, ...s }
}
