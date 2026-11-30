'use client'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { EmptyState } from '@/components/ui/EmptyState'
import { Card } from '@/components/ui/Card'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { readingsFor } from '@/lib/local/repo'
import { formatDistance } from '@/lib/domain/units'
import { deleteReading, logMileage, markReadingCorrect } from '@/features/vehicles/actions'
import type { OdometerReading } from '@/lib/domain/types'
import { isIntIn, MAX_ODOMETER } from '@/lib/domain/limits'
import { Select, useToday, useVehicles } from '@/features/vehicles/shared'

export default function Mileage() {
  const db = useUserDb()
  const user = useUser()
  const vehicles = useVehicles()
  const today = useToday()
  const [vid, setVid] = useState('')
  const [date, setDate] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const id = vid || vehicles?.[0]?.id || ''
  const v = vehicles?.find((x) => x.id === id)
  useEffect(() => { if (!date) setDate(today) }, [today, date])
  const recent = useLiveQuery(async () => (id
    ? ((await db.table('odometer_readings').where('vehicleId').equals(id).toArray()) as OdometerReading[])
      .filter((r) => !r.deletedAt).sort((a, b) => b.readOn.localeCompare(a.readOn) || b.valueKm - a.valueKm).slice(0, 20)
    : []), [db, id]) ?? []

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!v) return <EmptyState title="No vehicles yet">Add a vehicle first.</EmptyState>

  const submit = async (confirmLower: boolean) => {
    if (!isIntIn(value, 0, MAX_ODOMETER)) return setError('Enter a whole number from 0 to 2,000,000')
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      const res = await logMileage(db, user.id, v.id, date || today, Number(value), confirmLower)
      if (res.needsConfirm) {
        const high = Math.max(...(await readingsFor(db, v.id)).filter((r) => !r.deleted && !r.flaggedLower).map((r) => r.valueKm))
        return setConfirm(formatDistance(high, v.unit))
      }
      setConfirm(null); setValue(''); setDone(true)
    } catch (err) {
      setError(`Could not save: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setDone(false); void submit(false) }} noValidate>
      <h1 className="font-display text-2xl font-bold tracking-tight">Log mileage</h1>
      <Select label="Vehicle" value={id} onChange={(e) => { setVid(e.target.value); setConfirm(null); setDone(false) }}>
        {vehicles.map((x) => <option key={x.id} value={x.id}>{x.nickname}</option>)}
      </Select>
      <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <Field label={`Odometer (${v.unit})`} inputMode="numeric" value={value} onChange={(e) => { setValue(e.target.value); setConfirm(null) }} error={error} />
      {confirm && (
        <div role="alertdialog" aria-label="Confirm lower reading" className="flex flex-col gap-2 rounded-xl border border-danger-border bg-danger-bg p-3">
          <p>This reading is lower than the last one ({confirm}). Save it anyway?</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void submit(true)}>Save anyway</Button>
          </div>
        </div>
      )}
      {done && <p role="status" className="text-sm text-muted">Saved.</p>}
      <Button type="submit" disabled={busy}>Save reading</Button>

      <h2 className="mt-4 font-display text-lg font-bold">Recent readings</h2>
      {recent.length === 0 && <p className="text-sm text-muted">No readings yet.</p>}
      {recent.map((r) => (
        <Card key={r.id} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <p>{r.readOn} · <span className="font-medium">{formatDistance(r.valueKm, v.unit)}</span>{r.source === 'service' ? <span className="text-sm text-muted"> · service</span> : null}</p>
            {r.flaggedLower && <span className="rounded-full border border-danger-border bg-danger-bg px-2 font-mono text-xs font-semibold text-danger">Flagged lower</span>}
          </div>
          <div className="flex gap-2">
            {r.flaggedLower && <Button variant="secondary" onClick={() => void markReadingCorrect(db, user.id, r.id)}>Mark as correct</Button>}
            <Button variant="danger" onClick={() => {
              if (window.confirm(`Delete the ${formatDistance(r.valueKm, v.unit)} reading from ${r.readOn}?`)) void deleteReading(db, user.id, r.id)
            }}>Delete</Button>
          </div>
        </Card>
      ))}
    </form>
  )
}
