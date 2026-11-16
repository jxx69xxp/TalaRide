'use client'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { readingsFor } from '@/lib/local/repo'
import { formatDistance } from '@/lib/domain/units'
import { logMileage } from '@/features/vehicles/actions'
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

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!v) return <EmptyState title="No vehicles yet">Add a vehicle first.</EmptyState>

  const submit = async (confirmLower: boolean) => {
    if (!/^\d+$/.test(value)) return setError('Enter a whole number, 0 or more')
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
      <h1 className="text-xl font-semibold">Log mileage</h1>
      <Select label="Vehicle" value={id} onChange={(e) => { setVid(e.target.value); setConfirm(null); setDone(false) }}>
        {vehicles.map((x) => <option key={x.id} value={x.id}>{x.nickname}</option>)}
      </Select>
      <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <Field label={`Odometer (${v.unit})`} inputMode="numeric" value={value} onChange={(e) => { setValue(e.target.value); setConfirm(null) }} error={error} />
      {confirm && (
        <div role="alertdialog" aria-label="Confirm lower reading" className="flex flex-col gap-2 rounded-card border border-danger bg-surface p-3">
          <p>This reading is lower than the last one ({confirm}). Save it anyway?</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void submit(true)}>Save anyway</Button>
          </div>
        </div>
      )}
      {done && <p role="status" className="text-sm text-muted">Saved.</p>}
      <Button type="submit" disabled={busy}>Save reading</Button>
    </form>
  )
}
