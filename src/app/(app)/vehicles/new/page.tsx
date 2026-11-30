'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Card } from '@/components/ui/Card'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { templateFor, type Powertrain } from '@/lib/domain/templates'
import { fromKm, toKm, type Unit } from '@/lib/domain/units'
import { isIntIn, MAX_INTERVAL_DISTANCE, MAX_MONTHS, MAX_ODOMETER } from '@/lib/domain/limits'
import { createVehicleWithSchedule, type RuleInput } from '@/features/vehicles/actions'
import { BODY_TYPES, Chips, POWERTRAINS, Select, useToday, validateIdentity } from '@/features/vehicles/shared'
import type { BodyType } from '@/lib/domain/types'

type Row = RuleInput & { last: boolean; date: string; odo: string; months: string; dist: string }
type RowErr = { months?: string; dist?: string; rule?: string; odo?: string }

export default function NewVehicle() {
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const today = useToday()
  const [step, setStep] = useState(1)
  const [f, setF] = useState({ nickname: '', brand: '', model: '', year: '', variant: '', plate: '', vin: '', powertrain: 'gas' as Powertrain, bodyType: 'car' as BodyType, unit: 'km' as Unit, odo: '0' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const [rowErrors, setRowErrors] = useState<RowErr[]>([])
  const [saveError, setSaveError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  const next = () => {
    const e: Record<string, string> = validateIdentity(f, new Date().getFullYear() + 1)
    if (!isIntIn(f.odo, 0, MAX_ODOMETER)) e.odo = 'Enter a whole number from 0 to 2,000,000'
    setErrors(e)
    if (Object.keys(e).length) return
    setRows(templateFor(f.powertrain, f.bodyType).map((r) => ({
      ...r, include: !r.optional, last: false, date: today, odo: f.odo,
      months: r.intervalMonths?.toString() ?? '', dist: r.intervalDistanceKm == null ? '' : String(fromKm(r.intervalDistanceKm, f.unit)),
    })))
    setStep(2)
  }
  const patch = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))

  const validateRows = (): RowErr[] => rows.map((r) => {
    const e: RowErr = {}
    if (!r.include) return e
    if (r.months && !isIntIn(r.months, 1, MAX_MONTHS)) e.months = 'Whole number from 1 to 600, or leave empty'
    if (r.dist && !isIntIn(r.dist, 1, MAX_INTERVAL_DISTANCE)) e.dist = 'Whole number from 1 to 1,000,000, or leave empty'
    if (!r.months && !r.dist) e.rule = 'Set a months or distance interval'
    if (r.last && r.odo !== '' && !isIntIn(r.odo, 0, MAX_ODOMETER)) e.odo = 'Whole number from 0 to 2,000,000'
    return e
  })

  const save = async () => {
    const errs = validateRows()
    setRowErrors(errs)
    if (errs.some((e) => Object.keys(e).length)) return
    setBusy(true)
    setSaveError(null)
    try {
      await createVehicleWithSchedule(db, user.id, {
        nickname: f.nickname.trim(), brand: f.brand.trim(), model: f.model.trim(), year: Number(f.year),
        variant: f.variant.trim(), powertrain: f.powertrain, bodyType: f.bodyType, plate: f.plate.trim(), vin: f.vin.trim(), unit: f.unit,
        startOdometer: Number(f.odo), today,
        rules: rows.map((r) => ({
          partType: r.partType, name: r.name, kind: r.kind, optional: r.optional, include: r.include,
          intervalMonths: r.months ? Number(r.months) : null,
          intervalDistanceKm: r.dist ? toKm(Number(r.dist), f.unit) : null,
          ...(r.last ? { baselineOn: r.date || today, baselineOdometer: r.odo === '' ? Number(f.odo) : Number(r.odo) } : {}),
        })),
      })
      router.push('/vehicles')
    } catch (err) {
      setSaveError(`Could not save the vehicle: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  if (step === 1)
    return (
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); next() }} noValidate>
        <h1 className="font-display text-2xl font-bold tracking-tight">Add New Vehicle</h1>
        <p className="-mt-2 text-sm text-muted">Pick the type and fuel, then the basics. You review the starting schedule next.</p>
        <Chips label="1. Vehicle type" value={f.bodyType} options={BODY_TYPES} onChange={(bodyType) => setF({ ...f, bodyType })} />
        <Chips label="Powertrain & fuel" value={f.powertrain} options={POWERTRAINS} cols={5} onChange={(powertrain) => setF({ ...f, powertrain })} />
        <Field label="Nickname" value={f.nickname} onChange={set('nickname')} error={errors.nickname} />
        <Field label="Brand" value={f.brand} onChange={set('brand')} error={errors.brand} />
        <Field label="Model" value={f.model} onChange={set('model')} error={errors.model} />
        <Field label="Year" inputMode="numeric" value={f.year} onChange={set('year')} error={errors.year} />
        <Field label="Variant (optional)" value={f.variant} onChange={set('variant')} />
        <Field label="Plate (optional)" value={f.plate} onChange={set('plate')} />
        <Field label="VIN (optional)" value={f.vin} onChange={set('vin')} />
        <Select label="Distance unit" value={f.unit} onChange={set('unit')}>
          <option value="km">Kilometres</option><option value="mi">Miles</option>
        </Select>
        <Field label={`Current odometer (${f.unit})`} inputMode="numeric" value={f.odo} onChange={set('odo')} error={errors.odo} />
        <Button type="submit">Next: review schedule</Button>
      </form>
    )

  return (
    <div className="flex flex-col gap-3">
      <h1 className="font-display text-2xl font-bold tracking-tight">Review schedule</h1>
      <p className="text-sm text-muted">Starting point — match your owner&apos;s manual</p>
      {rows.map((r, i) => (
        <Card key={r.name} className="flex flex-col gap-2">
          <label className="flex min-h-tap items-center gap-2 font-medium">
            <input type="checkbox" className="size-5" checked={r.include} onChange={(e) => patch(i, { include: e.target.checked })} />
            {r.name}
          </label>
          {r.include && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Every (months)" inputMode="numeric" value={r.months} onChange={(e) => patch(i, { months: e.target.value })} error={rowErrors[i]?.months} />
                <Field label={`Every (${f.unit})`} inputMode="numeric" value={r.dist} onChange={(e) => patch(i, { dist: e.target.value })} error={rowErrors[i]?.dist} />
              </div>
              {rowErrors[i]?.rule && <p role="alert" className="text-sm text-danger">{rowErrors[i].rule}</p>}
              <label className="flex min-h-tap items-center gap-2 text-sm">
                <input type="checkbox" className="size-5" checked={r.last} onChange={(e) => patch(i, { last: e.target.checked })} />
                I know when this was last done
              </label>
              {r.last && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Last done on" type="date" value={r.date} onChange={(e) => patch(i, { date: e.target.value })} />
                  <Field label={`Odometer (${f.unit})`} inputMode="numeric" value={r.odo} onChange={(e) => patch(i, { odo: e.target.value })} error={rowErrors[i]?.odo} />
                </div>
              )}
            </>
          )}
        </Card>
      ))}
      <p className="text-sm text-muted">Rules without a last-done date show as &quot;needs setup&quot;.</p>
      {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
        <Button className="flex-1" disabled={busy} onClick={save}>Save vehicle</Button>
      </div>
    </div>
  )
}
