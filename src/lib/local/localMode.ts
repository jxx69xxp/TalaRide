import { Dexie } from 'dexie'
import { openUserDb, SYNCED_TABLES, type TalaDb } from './db'
import { stableId } from './ids'

// No-account mode: records live only in this browser under a random local id, with no sync.
// Signing in later moves them into the account's local DB and queues them for upload.
const KEY = 'talaride:localUser'

export const getLocalUserId = (): string | null => {
  try { return localStorage.getItem(KEY) } catch { return null }
}

export const startLocalMode = (): string => {
  const id = getLocalUserId() ?? crypto.randomUUID()
  localStorage.setItem(KEY, id)
  return id
}

export const endLocalMode = async (): Promise<void> => {
  const id = getLocalUserId()
  try { localStorage.removeItem(KEY) } catch {}
  if (id) await Dexie.delete(`talaride_${id}`)
}

/** The stable-id key a row's id was derived from (see stableId callers), or null for random ids. */
const stableKey = (table: string, row: Record<string, unknown>): string | null => {
  if (table === 'part_types' && typeof row.name === 'string') return row.name.toLowerCase()
  if (table === 'shops' && typeof row.googlePlaceId === 'string' && row.googlePlaceId) return `place:${row.googlePlaceId}`
  return null
}

/**
 * Copy every local-mode record into `to` (the signed-in account's DB) and queue each for upload.
 * Ids derived from the local owner are re-derived for the account so devices still converge, and
 * references to them are rewritten. Rows the account DB already has are kept as they are.
 * The local profile is dropped: the account has its own. Returns the number of rows copied.
 */
export const migrateLocalData = async (from: TalaDb, to: TalaDb, toOwnerId: string): Promise<number> => {
  const fromOwner = from.name.replace(/^talaride_/, '')
  const tables = SYNCED_TABLES.filter((t) => t !== 'profiles')
  const rows = new Map(await Promise.all(tables.map(async (t) => [t, await from.table(t).toArray()] as const)))

  const remap = new Map<string, string>()
  for (const [t, list] of rows) {
    for (const r of list) {
      const key = stableKey(t, r)
      if (key && r.id === (await stableId(fromOwner, key))) remap.set(r.id, await stableId(toOwnerId, key))
    }
  }
  const fix = (r: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && remap.has(v) ? remap.get(v) : v]))

  const blobs = await from.blobs.toArray()
  let copied = 0
  await to.transaction('rw', [...tables.map((t) => to.table(t)), to.outbox, to.blobs], async () => {
    for (const [t, list] of rows) {
      for (const r of list) {
        const row: Record<string, unknown> & { id: string } = { ...fix(r), id: remap.get(r.id) ?? r.id, ownerId: toOwnerId, version: 0, lastOpId: null }
        // Storage objects live at {owner}/{attachment id}; uploads use the new owner, so the stored path must too.
        if (t === 'attachments') row.storagePath = `${toOwnerId}/${row.id}`
        if (await to.table(t).get(row.id)) continue
        await to.table(t).put(row)
        await to.outbox.add({ table: t, id: row.id, opId: crypto.randomUUID(), payload: row, baseVersion: 0, attempts: 0 })
        copied++
      }
    }
    for (const b of blobs) if (!(await to.blobs.get(b.id))) await to.blobs.put(fix(b) as typeof b)
  })
  return copied
}

/** Move a pending local-mode session into `userId`'s DB, then remove local mode. No-op without one. */
export const adoptLocalData = async (userId: string): Promise<number> => {
  const localId = getLocalUserId()
  if (!localId || localId === userId) return 0
  const from = openUserDb(localId)
  const to = openUserDb(userId)
  try {
    return await migrateLocalData(from, to, userId)
  } finally {
    from.close()
    to.close()
    await endLocalMode()
  }
}
