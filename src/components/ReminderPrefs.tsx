'use client'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { fromKm, type Unit } from '@/lib/domain/units'
import { saveRow } from '@/lib/local/repo'
import { profilePatch } from '@/lib/push/prefs'
import { requestSync } from '@/lib/sync/engine'
import type { Profile } from '@/lib/domain/types'

const DEFAULTS = { notifyEmail: true, leadDays: 7, leadDistanceKm: 500, defaultUnit: 'km' as Unit } // fallback for missing fields on an existing row

export function ReminderPrefs() {
  const db = useUserDb()
  const { id } = useUser()
  const profile = useLiveQuery(async () => ({ row: (await db.table('profiles').get(id)) as Profile | undefined }), [db, id])
  const [form, setForm] = useState<{ notifyEmail: boolean; leadDays: string; leadDistance: string; defaultUnit: Unit } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [dirty, setDirty] = useState(false)

  // Seed from the local profile row (never from defaults); reseed on pulls until the user edits.
  const row = profile?.row
  useEffect(() => {
    if (!row || dirty) return
    const p = { ...DEFAULTS, ...row }
    setForm({ notifyEmail: p.notifyEmail, leadDays: String(p.leadDays), leadDistance: String(fromKm(p.leadDistanceKm, p.defaultUnit)), defaultUnit: p.defaultUnit })
  }, [row, dirty])

  if (!form || !row) return <p className="text-muted">{profile ? 'Loading your settings… connect to the internet once to sync them.' : 'Loading…'}</p>
  const set = (patch: Partial<typeof form>) => { setSaved(false); setDirty(true); setForm({ ...form, ...patch }) }

  const save = async () => {
    if (busy || !row) return
    setBusy(true)
    setError(null)
    try {
      const patch = profilePatch(form)
      await saveRow<Profile>(db, 'profiles', { id, ...patch }, id)
      requestSync()
      setSaved(true)
      setDirty(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <label className="flex min-h-tap items-center gap-3">
        <input type="checkbox" checked={form.notifyEmail} onChange={(e) => set({ notifyEmail: e.target.checked })} className="size-5" />
        Email me service reminders
      </label>
      <Field label="Remind me this many days ahead" type="number" inputMode="numeric" min={0} max={60} step={1} value={form.leadDays} onChange={(e) => set({ leadDays: e.target.value })} />
      <Field label={`Remind me this many ${form.defaultUnit} ahead`} type="number" inputMode="numeric" min={0} value={form.leadDistance} onChange={(e) => set({ leadDistance: e.target.value })} />
      <label className="flex flex-col gap-1 text-sm font-medium">
        Distance unit
        <select value={form.defaultUnit} onChange={(e) => set({ defaultUnit: e.target.value as Unit })} className="min-h-12 rounded-xl border border-border-strong bg-surface px-3.5 text-text shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25">
          <option value="km">Kilometres (km)</option>
          <option value="mi">Miles (mi)</option>
        </select>
      </label>
      <Field label="Currency" value="PHP" readOnly />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {saved && <p role="status" className="text-sm text-muted">Saved.</p>}
      <Button type="submit" disabled={busy}>Save reminder settings</Button>
    </form>
  )
}
