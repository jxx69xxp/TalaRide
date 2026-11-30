'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Icon } from '@/components/ui/Icon'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { BLOWBAGETS, checksFor, passedCount, saveCheck, type ChecklistKey } from '@/features/checklist/actions'
import { Select, useChosenVehicle, useToday, useVehicles } from '@/features/vehicles/shared'

const empty = (): Record<ChecklistKey, boolean> => Object.fromEntries(BLOWBAGETS.map(({ key }) => [key, false])) as Record<ChecklistKey, boolean>
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

function Checklist() {
  const db = useUserDb()
  const user = useUser()
  const today = useToday()
  const vehicles = useVehicles()
  const param = useSearchParams().get('vehicle')
  const chosen = useChosenVehicle(vehicles)
  const [vid, setVid] = useState<string | null>(null)
  const vehicle = vehicles?.find((v) => v.id === (vid ?? param)) ?? chosen.vehicle
  const [items, setItems] = useState(empty)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const history = useLiveQuery(() => (vehicle ? checksFor(db, vehicle.id) : []), [db, vehicle?.id]) ?? []

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!vehicle) return <EmptyState title="No vehicles yet"><Link href="/vehicles/new" className="text-primary">Add a vehicle</Link> to run a pre-trip check.</EmptyState>

  const passed = BLOWBAGETS.filter(({ key }) => items[key]).length
  const last = history[0]
  const save = async () => {
    setBusy(true); setError(null)
    try {
      const row = await saveCheck(db, user.id, { vehicleId: vehicle.id, checkedOn: today, items, notes: notes.trim() })
      setSaved(`Saved · ${passedCount(row)} of ${BLOWBAGETS.length} OK`)
      setItems(empty()); setNotes('')
    } catch (e) {
      setError(`Could not save: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <div className="flex items-center gap-2">
        <Icon name="check_circle" className="size-7 text-ok" />
        <h1 className="font-display text-2xl font-bold tracking-tight">BLOWBAGETS Check</h1>
      </div>
      <p className="-mt-2 text-sm text-muted">Walk around before a trip. Tick each item that is OK. Saved on this phone, works offline.</p>

      {vehicles.length > 1 && (
        <Select label="Vehicle" value={vehicle.id} onChange={(e) => { setVid(e.target.value); setSaved(null) }}>
          {vehicles.map((v) => <option key={v.id} value={v.id}>{v.nickname}</option>)}
        </Select>
      )}

      {last && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3 shadow-sm">
          <span className="flex flex-col">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted">Last check</span>
            <span className="text-sm font-semibold">{last.checkedOn === today ? 'Today' : shortDate(last.checkedOn)} · {passedCount(last)} of {BLOWBAGETS.length} OK</span>
            {passedCount(last) < BLOWBAGETS.length && (
              <span className="text-xs text-danger">Not OK: {BLOWBAGETS.filter(({ key }) => !last.items[key]).map((b) => b.label).join(', ')}</span>
            )}
          </span>
          <span className={`rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold uppercase ${passedCount(last) === BLOWBAGETS.length ? 'border-ok-border bg-ok-bg text-ok' : 'border-accent-border bg-accent-bg text-warn'}`}>
            {passedCount(last) === BLOWBAGETS.length ? 'All clear' : 'Needs attention'}
          </span>
        </div>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Checklist items</legend>
        {BLOWBAGETS.map(({ key, label, check }) => (
          <label key={key} className={`flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition ${items[key] ? 'border-ok-border bg-ok-bg' : 'border-border bg-surface-low'}`}>
            <span className="flex items-center gap-3">
              <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface font-display text-lg font-bold text-primary shadow-sm">{label[0]}</span>
              <span className="flex flex-col">
                <span className="font-semibold">{label}</span>
                <span className="text-xs text-muted">{check}</span>
              </span>
            </span>
            <input type="checkbox" className="size-6 shrink-0 accent-[var(--primary)]" checked={items[key]}
              onChange={(e) => { setItems({ ...items, [key]: e.target.checked }); setSaved(null) }} />
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor="check-notes" className="text-[13px] font-semibold">Notes (optional)</label>
        <textarea id="check-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Left rear tire a bit low, topped up at the gas station"
          className="rounded-xl border border-border-strong bg-surface p-3 text-sm shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25" />
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {saved && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-ok"><Icon name="check_circle" className="size-5" />{saved}</p>}
      <button type="submit" disabled={busy} className="min-h-12 rounded-xl bg-primary font-display text-lg font-bold text-primary-text shadow-sm active:scale-[0.98] disabled:opacity-60">
        {busy ? 'Saving…' : `Complete Pre-Trip (${passed}/${BLOWBAGETS.length} OK)`}
      </button>

      {history.length > 1 && (
        <section aria-label="Earlier checks" className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-bold">Earlier checks</h2>
          {history.slice(1, 6).map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-2 text-sm">
              <span>{shortDate(c.checkedOn)}{c.notes && <span className="text-muted"> · {c.notes}</span>}</span>
              <span className="font-mono font-semibold">{passedCount(c)}/{BLOWBAGETS.length}</span>
            </div>
          ))}
        </section>
      )}
    </form>
  )
}

export default function ChecklistPage() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Checklist /></Suspense>
}
