'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Field } from '@/components/ui/Field'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { todayIn } from '@/lib/domain/dates'
import { formatDistance, fromKm, type Unit } from '@/lib/domain/units'
import type { Powertrain } from '@/lib/domain/templates'
import type { PartType } from '@/lib/domain/types'
import { ruleDues, snoozeRule, type RuleDue } from '@/features/service/queries'
import { isIntIn, MAX_ODOMETER } from '@/lib/domain/limits'
import { addRule, clearSnooze, partTypesForRules, parseInterval, ruleLabel, saveBaseline, saveInterval, setRuleActive, type IntervalErrors } from '@/features/service/schedule'
import { Select, useProfilePrefs, useVehicles } from '@/features/vehicles/shared'

const STATUS: Record<string, string> = {
  overdue: 'Overdue', due_soon: 'Due soon', ok: 'OK', snoozed: 'Snoozed', needs_setup: 'Needs setup', inactive: 'Disabled',
}

/** Runs a save with a busy guard and an error message. */
const useRun = () => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    if (busy) return
    setBusy(true); setError(null)
    try { await fn(); after?.() } catch (e) { setError(`Could not save: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  return { busy, error, run }
}

function IntervalForm({ initM, initD, onSubmit, unit, busy, label }: {
  initM: string; initD: string; unit: Unit; busy: boolean; label: string
  onSubmit: (m: number | null, d: number | null) => void
}) {
  const [m, setM] = useState(initM)
  const [d, setD] = useState(initD)
  const [errs, setErrs] = useState<IntervalErrors>({})
  return (
    <form noValidate className="flex flex-col gap-2" onSubmit={(e) => {
      e.preventDefault()
      const r = parseInterval(m, d)
      if (!r.ok) return setErrs(r.errors)
      setErrs({}); onSubmit(r.months, r.distance)
    }}>
      <Field label="Every (months)" inputMode="numeric" value={m} onChange={(e) => setM(e.target.value)} error={errs.months} />
      <Field label={`Every (${unit})`} inputMode="numeric" value={d} onChange={(e) => setD(e.target.value)} error={errs.distance} />
      <Button type="submit" disabled={busy}>{label}</Button>
    </form>
  )
}

function RuleCard({ item, unit, today }: { item: RuleDue; unit: Unit; today: string }) {
  const db = useUserDb()
  const { id: owner } = useUser()
  const { rule, due } = item
  const [mode, setMode] = useState<'interval' | 'baseline' | 'snooze' | null>(null)
  const [on, setOn] = useState(rule.baselineOn ?? today)
  const [odo, setOdo] = useState(rule.baselineOdometerKm != null ? String(fromKm(rule.baselineOdometerKm, unit)) : '')
  const [odoErr, setOdoErr] = useState<string | null>(null)
  const [until, setUntil] = useState('')
  const { busy, error, run } = useRun()
  const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10)
  const close = () => setMode(null)
  const toggle = (m: typeof mode) => setMode(mode === m ? null : m)

  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium">{ruleLabel(rule)}</p>
        <span className="text-sm text-muted">{STATUS[due.status]}{due.status === 'snoozed' && rule.snoozedUntil ? ` until ${rule.snoozedUntil}` : ''}</span>
      </div>
      <p className="text-sm text-muted">
        Next due: {due.nextDueDate ?? '—'} · {due.nextDueOdometerKm != null ? formatDistance(due.nextDueOdometerKm, unit) : '—'}
      </p>
      <p className="text-sm text-muted">
        Every {[rule.intervalMonths && `${rule.intervalMonths} months`, rule.intervalDistanceKm && formatDistance(rule.intervalDistanceKm, unit)].filter(Boolean).join(' or ')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => toggle('interval')}>Edit interval</Button>
        <Button variant="secondary" onClick={() => toggle('baseline')}>Baseline</Button>
        {rule.active && <Button variant="secondary" onClick={() => toggle('snooze')}>Snooze</Button>}
        {rule.snoozedUntil && rule.snoozedUntil > today && (
          <Button variant="secondary" disabled={busy} onClick={() => void run(() => clearSnooze(db, owner, rule.id))}>Clear snooze</Button>
        )}
        <Button variant="secondary" disabled={busy} onClick={() => void run(() => setRuleActive(db, owner, rule.id, !rule.active))}>
          {rule.active ? 'Disable' : 'Enable'}
        </Button>
      </div>

      {mode === 'interval' && (
        <IntervalForm label="Save interval" unit={unit} busy={busy}
          initM={rule.intervalMonths ? String(rule.intervalMonths) : ''}
          initD={rule.intervalDistanceKm ? String(fromKm(rule.intervalDistanceKm, unit)) : ''}
          onSubmit={(m, d) => void run(() => saveInterval(db, owner, rule.id, unit, m, d), close)} />
      )}
      {mode === 'baseline' && (
        <form noValidate className="flex flex-col gap-2" onSubmit={(e) => {
          e.preventDefault()
          if (!on) return setOdoErr('Pick the date it was last done')
          if (!isIntIn(odo, 0, MAX_ODOMETER)) return setOdoErr('Enter a whole number from 0 to 2,000,000')
          setOdoErr(null)
          void run(() => saveBaseline(db, owner, rule, unit, on, Number(odo)), close)
        }}>
          <Field label="Last done on" type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} />
          <Field label={`Odometer then (${unit})`} inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} error={odoErr} />
          <Button type="submit" disabled={busy}>Save baseline</Button>
        </form>
      )}
      {mode === 'snooze' && (
        <form noValidate className="flex flex-col gap-2" onSubmit={(e) => {
          e.preventDefault()
          if (until < tomorrow) return setOdoErr(`Pick ${tomorrow} or later`)
          setOdoErr(null)
          void run(() => snoozeRule(db, owner, rule.id, until), close)
        }}>
          <Field label="Snooze until" type="date" min={tomorrow} value={until} onChange={(e) => setUntil(e.target.value)} error={odoErr} />
          <Button type="submit" disabled={busy}>Snooze</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Card>
  )
}

function AddRule({ vehicleId, unit, powertrain }: { vehicleId: string; unit: Unit; powertrain: Powertrain }) {
  const db = useUserDb()
  const { id: owner } = useUser()
  const allParts = useLiveQuery(async () => ((await db.table('part_types').toArray()) as PartType[]).filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)), [db]) ?? []
  const parts = partTypesForRules(allParts, powertrain)
  const [open, setOpen] = useState(false)
  const [partId, setPartId] = useState('')
  const [kind, setKind] = useState<'replace' | 'inspect'>('replace')
  const { busy, error, run } = useRun()
  const part = parts.find((p) => p.id === partId) ?? parts[0]
  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Add rule</Button>
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-semibold">Add rule</h2>
      <Select label="Part type" value={part?.id ?? ''} onChange={(e) => setPartId(e.target.value)}>
        {parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      <Select label="Kind" value={kind} onChange={(e) => setKind(e.target.value as 'replace' | 'inspect')}>
        <option value="replace">Replace</option>
        <option value="inspect">Inspect</option>
      </Select>
      <IntervalForm label="Add rule" unit={unit} busy={busy || !part} initM="" initD=""
        onSubmit={(months, distance) => void run(() => addRule(db, owner, vehicleId, unit, { part: part!, kind, months, distance }), () => setOpen(false))} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
    </Card>
  )
}

function Schedule() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const { tz, lead } = useProfilePrefs()
  const today = todayIn(tz)
  const id = useSearchParams().get('vehicle')
  const vehicle = vehicles?.find((v) => v.id === id) ?? vehicles?.[0]
  const dues = useLiveQuery(() => (vehicle ? ruleDues(db, vehicle.id, today, lead) : undefined), [db, vehicle?.id, today, lead.days, lead.distanceKm])
  if (!vehicles || (vehicle && !dues)) return <p className="text-muted">Loading…</p>
  if (!vehicle) return <EmptyState title="No vehicles yet"><Link href="/vehicles/new" className="text-primary">Add a vehicle</Link> first.</EmptyState>
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Schedule · {vehicle.nickname}</h1>
      {dues!.length === 0 && <EmptyState title="No rules yet">Add a rule to start tracking.</EmptyState>}
      {dues!.map((d) => <RuleCard key={d.rule.id} item={d} unit={vehicle.unit} today={today} />)}
      <AddRule vehicleId={vehicle.id} unit={vehicle.unit} powertrain={vehicle.powertrain} />
      <Link href="/" className="flex min-h-tap items-center text-primary">Back to dashboard</Link>
    </div>
  )
}

export default function SchedulePage() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Schedule /></Suspense>
}
