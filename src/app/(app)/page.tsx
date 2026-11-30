'use client'
import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Icon } from '@/components/ui/Icon'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { daysBetween, todayIn } from '@/lib/domain/dates'
import { ruleLabel, type DueResult } from '@/lib/domain/due'
import { formatDistance, fromKm, type Unit } from '@/lib/domain/units'
import { isIntIn, MAX_ODOMETER } from '@/lib/domain/limits'
import type { Vehicle } from '@/lib/domain/types'
import { syncNow, useSyncStatus } from '@/lib/sync/engine'
import { snoozeRule, type RuleDue } from '@/features/service/queries'
import { logMileage } from '@/features/vehicles/actions'
import { dueProgress, garageData, type Activity } from '@/features/vehicles/garage'
import { useVehiclePhotoUrl } from '@/features/vehicles/photo'
import { bodyLabel, powertrainLabel, useChosenVehicle, useProfilePrefs, useVehicles, VehicleThumb } from '@/features/vehicles/shared'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const sectionTitle = 'font-display text-lg font-bold tracking-tight'

/** "Overdue by 450 km · 3 days" / "Due in 650 km · 14 days" from whichever dimensions the rule has. */
const gapText = (due: DueResult, unit: Unit, today: string) => {
  const odo = due.estimatedOdometerKm ?? due.lastDoneOdometerKm
  const km = due.nextDueOdometerKm != null && odo != null ? due.nextDueOdometerKm - odo : null
  const days = due.nextDueDate ? daysBetween(today, due.nextDueDate) : null
  const dayText = (d: number) => `${d} day${d === 1 ? '' : 's'}`
  if (due.status === 'overdue') {
    const parts = [km != null && km < 0 && formatDistance(-km, unit), days != null && days < 0 && dayText(-days)].filter(Boolean)
    return parts.length ? `Overdue by ${parts.join(' · ')}` : 'Overdue'
  }
  const parts = [km != null && km >= 0 && formatDistance(km, unit), days != null && days >= 0 && dayText(days)].filter(Boolean)
  return parts.length ? `Due in ${parts.join(' · ')}` : 'Due soon'
}
const dueAt = (due: DueResult, unit: Unit) =>
  [due.nextDueOdometerKm != null && `Due at ${formatDistance(due.nextDueOdometerKm, unit)}`, due.nextDueDate && shortDate(due.nextDueDate)].filter(Boolean).join(' · ')

function VehiclePicker({ vehicle, vehicles, choose }: { vehicle: Vehicle; vehicles: Vehicle[]; choose: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <div className="relative" onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); trigger.current?.focus() } }}>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4 text-left shadow-sm transition active:scale-[0.99]">
        <span className="flex min-w-0 items-center gap-3">
          <VehicleThumb vehicle={vehicle} />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2">
              <span className="truncate font-display text-lg font-bold">{vehicle.nickname}</span>
              <span className="shrink-0 rounded-full border border-border bg-surface-high px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider">{powertrainLabel(vehicle.powertrain)}</span>
            </span>
            <span className="mt-0.5 flex items-center gap-2 font-mono text-xs text-muted">
              {vehicle.plate && <span className="rounded border border-border bg-surface-high px-1.5 py-0.5 font-semibold uppercase text-text">{vehicle.plate}</span>}
              <span className="truncate">{[vehicle.year, vehicle.brand, vehicle.model].filter(Boolean).join(' ')}</span>
            </span>
          </span>
        </span>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-high">
          <Icon name="expand_more" className={`size-5 transition ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div id={listId} aria-label="Choose vehicle" className="absolute inset-x-0 top-full z-30 mt-2 flex flex-col gap-1 rounded-2xl border border-border bg-surface p-2 shadow-xl">
          {vehicles.map((v) => {
            const on = v.id === vehicle.id
            return (
              <button key={v.id} type="button" aria-current={on || undefined} onClick={() => { choose(v.id); setOpen(false) }}
                className={`flex min-h-tap items-center gap-3 rounded-xl p-3 text-left ${on ? 'border border-accent-border bg-accent-bg' : ''}`}>
                <Icon name={on ? 'check_circle' : 'car'} className={`size-5 ${on ? 'text-primary' : 'text-muted'}`} />
                <span className="flex flex-col">
                  <span className="font-semibold">{v.nickname}</span>
                  <span className="font-mono text-xs text-muted">{[v.plate, bodyLabel(v), powertrainLabel(v.powertrain)].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            )
          })}
          <Link href="/vehicles/new" className="flex min-h-tap items-center gap-3 rounded-xl border border-dashed border-border-strong bg-surface-low p-3 font-semibold text-primary">
            <Icon name="add_circle" className="size-5" /> Add vehicle to TalaRide
          </Link>
        </div>
      )}
    </div>
  )
}

function SyncBanner() {
  const { online, workOffline, pending } = useSyncStatus()
  const { local } = useUser()
  const [busy, setBusy] = useState(false)
  const offline = !online || workOffline
  if (local || (!offline && pending === 0)) return null
  return (
    <div role="status" className="flex items-center justify-between gap-2 rounded-2xl border border-accent-border bg-accent-bg px-4 py-3">
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="relative flex size-2.5 shrink-0">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-accent" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-mono text-xs font-bold uppercase tracking-wide text-warn">
            {offline ? 'Offline mode' : 'Waiting to sync'}{pending > 0 && ` · ${pending} staged on phone`}
          </span>
          <span className="text-xs text-warn">{offline ? 'Changes save on this phone and sync when you are back online.' : 'Changes on this phone are uploading.'}</span>
        </span>
      </span>
      {!offline && pending > 0 && (
        <button type="button" disabled={busy} onClick={() => { setBusy(true); void syncNow().finally(() => setBusy(false)) }}
          className="flex min-h-tap shrink-0 items-center gap-1.5 rounded-lg border border-accent-border bg-surface px-3 font-mono text-[11px] font-semibold">
          <Icon name="sync" className={`size-4 text-primary ${busy ? 'animate-spin' : ''}`} /> Sync now
        </button>
      )}
    </div>
  )
}

function MileageSheet({ vehicle, latestKm, today, dialog }: { vehicle: Vehicle; latestKm: number | null; today: string; dialog: React.RefObject<HTMLDialogElement | null> }) {
  const db = useUserDb()
  const user = useUser()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmLower, setConfirmLower] = useState(false)
  const [busy, setBusy] = useState(false)
  const unit = vehicle.unit
  const prev = latestKm == null ? null : fromKm(latestKm, unit)
  const delta = prev != null && value !== '' && isIntIn(value, 0, MAX_ODOMETER) ? Number(value) - prev : null
  const close = () => { setValue(''); setError(null); setConfirmLower(false); dialog.current?.close() }
  const save = async (force: boolean) => {
    if (!isIntIn(value, 0, MAX_ODOMETER)) return setError('Enter a whole number from 0 to 2,000,000')
    setBusy(true); setError(null)
    try {
      const res = await logMileage(db, user.id, vehicle.id, today, Number(value), force)
      if (res.needsConfirm) return setConfirmLower(true)
      close()
    } catch (e) {
      setError(`Could not save: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="mileage-title" onClose={() => { setValue(''); setError(null); setConfirmLower(false) }}
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl border-t border-border bg-surface p-4 text-text shadow-2xl backdrop:bg-inverse/50 sm:mx-auto sm:max-w-md">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); void save(false) }} className="flex flex-col gap-4" noValidate>
        <div className="flex items-center justify-between">
          <h2 id="mileage-title" className="flex items-center gap-2 font-display text-xl font-bold"><Icon name="speed" className="size-6 text-primary" /> Quick Odometer Log</h2>
          <button type="button" onClick={close} className="flex size-11 items-center justify-center rounded-full bg-surface-high text-muted"><Icon name="close" label="Close" className="size-5" /></button>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="odo-sheet" className="font-mono text-xs font-medium uppercase text-muted">Current odometer value</label>
          <div className="flex items-center rounded-xl border border-border-strong bg-surface-low px-4 py-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
            <input id="odo-sheet" autoFocus inputMode="numeric" value={value} onChange={(e) => { setValue(e.target.value.replace(/[^\d]/g, '')); setConfirmLower(false) }}
              placeholder={prev != null ? String(prev) : '0'} aria-invalid={!!error} aria-describedby="odo-sheet-help"
              className="w-full bg-transparent font-mono text-3xl font-bold outline-none" />
            <span className="font-mono text-xs font-bold uppercase text-primary">{unit}</span>
          </div>
          <span id="odo-sheet-help" className="mt-1 text-xs font-medium text-muted">
            {prev != null ? <>Previous: {formatDistance(latestKm!, unit)}{delta != null && <> ({delta >= 0 ? '+' : ''}{delta.toLocaleString()} {unit})</>}</> : 'First reading for this vehicle.'} · {shortDate(today)}
          </span>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
        {confirmLower ? (
          <div role="alertdialog" aria-label="Confirm lower reading" className="flex flex-col gap-2 rounded-xl border border-danger-border bg-danger-bg p-3 text-sm text-danger">
            <p>This is lower than your last reading. Save it anyway? It will be flagged for review.</p>
            <button type="button" disabled={busy} onClick={() => void save(true)} className="min-h-tap rounded-xl bg-primary font-bold text-primary-text">Save anyway</button>
          </div>
        ) : (
          <button type="submit" disabled={busy} className="min-h-12 rounded-xl bg-primary font-display text-lg font-bold text-primary-text shadow-sm transition active:scale-[0.98] disabled:opacity-60">
            {busy ? 'Saving…' : 'Save reading'}
          </button>
        )}
        <Link href="/mileage" className="flex min-h-tap items-center justify-center text-sm font-semibold text-primary">All readings and corrections</Link>
      </form>
    </dialog>
  )
}

function AlertCard({ d, unit, today, vehicleId }: { d: RuleDue; unit: Unit; today: string; vehicleId: string }) {
  const db = useUserDb()
  const user = useUser()
  const overdue = d.due.status === 'overdue'
  const p = dueProgress(d.rule, d.due, today)
  return (
    <div className={`flex flex-col gap-2 rounded-2xl border p-4 shadow-sm ${overdue ? 'border-danger-border bg-danger-bg' : 'border-accent-border bg-accent-bg'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {overdue
          ? <span className="flex items-center gap-1 rounded bg-danger px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-surface"><Icon name="warning" className="size-3.5" /> Overdue</span>
          : <span className="rounded border border-accent-border bg-surface px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-warn">Due soon</span>}
        <span className="font-display text-lg font-bold">{ruleLabel(d.rule)}</span>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className={`font-bold ${overdue ? 'text-danger' : 'text-warn'}`}>{gapText(d.due, unit, today)}</span>
          <span className="font-mono text-xs font-medium text-muted">{dueAt(d.due, unit)}</span>
        </div>
        {p != null && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-high" role="progressbar" aria-label={`${ruleLabel(d.rule)} interval used`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-full rounded-full ${overdue ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${Math.round(p * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 pt-1">
        <button type="button" onClick={() => void snoozeRule(db, user.id, d.rule.id, plusDays(today, 7))}
          className="min-h-tap rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium">Snooze 7 days</button>
        <Link href={`/service/new?vehicle=${vehicleId}&rule=${d.rule.id}`}
          className="flex min-h-tap items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-bold text-primary-text shadow-sm">
          <Icon name="build" className="size-4" /> Log service
        </Link>
      </div>
    </div>
  )
}

function ActivityCard({ a, unit }: { a: Activity; unit: Unit }) {
  if (a.kind === 'reading')
    return (
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <span className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-high"><Icon name="speed" className="size-5" /></span>
          <span className="flex flex-col">
            <span className="font-display font-bold">Odometer reading: {formatDistance(a.odometerKm, unit)}</span>
            <span className="text-xs font-medium text-muted">{shortDate(a.date)}</span>
          </span>
        </span>
        {a.staged && <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-accent-border bg-accent-bg px-2.5 py-1 font-mono text-[11px] font-semibold text-warn"><span className="size-1.5 rounded-full bg-accent" />Phone staged</span>}
      </div>
    )
  return (
    <Link href={`/service/detail?id=${a.eventId}`} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <span className="flex items-start justify-between gap-2">
        <span className="flex items-start gap-3">
          <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent-border bg-accent-bg text-primary"><Icon name="build" className="size-5" /></span>
          <span className="flex flex-col">
            <span className="font-display font-bold leading-tight">{a.parts.length === 1 ? a.parts[0] : `${a.parts.length} items`} · {formatDistance(a.odometerKm, unit)}</span>
            <span className="text-xs font-medium text-muted">{[a.shopName, shortDate(a.date)].filter(Boolean).join(' · ')}</span>
          </span>
        </span>
        <span className="font-mono font-bold">{php(a.total)}</span>
      </span>
      {a.parts.length > 1 && (
        <span className="flex flex-wrap gap-1.5">
          {a.parts.map((p) => <span key={p} className="rounded-md border border-border bg-surface-high px-2 py-0.5 font-mono text-[11px] font-medium">{p}</span>)}
        </span>
      )}
      <span className="mt-0.5 flex items-center justify-between border-t border-border pt-2 text-muted">
        <span className="flex items-center gap-1.5 font-mono text-xs">
          <Icon name="receipt" className={`size-4 ${a.receipts ? 'text-ok' : ''}`} />
          {a.receipts ? `${a.receipts} receipt photo${a.receipts === 1 ? '' : 's'}` : 'No receipt attached'}
          {a.staged && ' · phone staged'}
        </span>
        <Icon name="chevron_right" className="size-5" />
      </span>
    </Link>
  )
}

function Vault({ vehicle }: { vehicle: Vehicle }) {
  const db = useUserDb()
  const url = useVehiclePhotoUrl(db, vehicle.id)
  if (!url) return null
  return (
    <section aria-label="Vehicle photo" className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className={sectionTitle}>Vehicle Visual Vault</h2>
        <Link href="/vehicles" className="flex min-h-tap items-center text-sm font-semibold text-primary">Change photo</Link>
      </div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-border shadow-sm">
        <img src={url} alt={`Photo of ${vehicle.nickname}`} className="size-full object-cover" />
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-inverse/80 to-transparent p-2.5 font-mono text-xs font-medium text-inverse-text">{vehicle.nickname}</span>
      </div>
    </section>
  )
}

export default function Garage() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const { vehicle, sorted, choose } = useChosenVehicle(vehicles)
  const { tz, lead } = useProfilePrefs()
  const today = todayIn(tz)
  const sheet = useRef<HTMLDialogElement>(null)
  const data = useLiveQuery(() => (vehicle ? garageData(db, vehicle.id, today, lead) : undefined), [db, vehicle?.id, today, lead.days, lead.distanceKm])

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!vehicle || !sorted) {
    return (
      <EmptyState title="No vehicles yet">
        <Link href="/vehicles/new" className="text-primary">Add your first vehicle</Link> to start tracking maintenance.
      </EmptyState>
    )
  }
  const unit = vehicle.unit
  const odoKm = data ? (data.estimate.projected && data.estimate.valueKm != null ? data.estimate.valueKm : data.latestReading?.valueKm ?? null) : null
  const alerts = data ? [...data.overdue, ...data.dueSoon] : []
  const quick = 'flex min-h-[68px] flex-col items-center justify-center rounded-2xl border p-3 text-sm font-semibold shadow-sm transition active:scale-[0.97]'

  return (
    <div className="flex flex-col gap-4">
      <VehiclePicker vehicle={vehicle} vehicles={sorted} choose={choose} />
      <SyncBanner />

      <section aria-label="Odometer" className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Icon name="speed" className="size-5 text-primary" />
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">Odometer</span>
          {data?.estimate.projected && <span className="ml-auto rounded border border-border bg-surface-high px-2 py-0.5 font-mono text-xs font-semibold text-muted">Estimate</span>}
        </div>
        {!data ? <p className="text-muted">Loading…</p> : odoKm == null ? <p className="text-muted">No readings yet. Log your odometer to track usage.</p> : (
          <div className="flex items-end justify-between gap-2">
            <div className="flex flex-col">
              <span className="flex items-baseline gap-1.5">
                <span className="font-mono text-4xl font-extrabold tracking-tight">{fromKm(odoKm, unit).toLocaleString()}</span>
                <span className="font-mono text-xs font-bold uppercase text-primary">{unit}</span>
              </span>
              {data.latestReading && <span className="mt-0.5 text-xs font-medium text-muted">Last recorded: {data.latestReading.readOn === today ? 'Today' : shortDate(data.latestReading.readOn)} · {data.latestReading.source === 'service' ? 'From a service' : 'Manual input'}</span>}
            </div>
            {data.rate != null && (
              <div className="flex flex-col items-end text-right">
                <span className="flex items-center gap-1 font-mono font-bold text-ok"><Icon name="trending_up" className="size-4" />+{Math.round(fromKm(data.rate, unit))} {unit}/day</span>
                <span className="text-xs font-medium text-muted">90-day average</span>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid grid-cols-3 gap-2.5">
        <button type="button" onClick={() => sheet.current?.showModal()} className={`${quick} border-border bg-surface`}>
          <Icon name="speed" className="size-6 text-primary" /><span className="mt-1">Log Mileage</span>
        </button>
        <Link href={`/service/new?vehicle=${vehicle.id}`} className={`${quick} border-primary bg-primary font-bold text-primary-text`}>
          <Icon name="build" className="size-6" /><span className="mt-1">Log Service</span>
        </Link>
        <Link href={`/checklist?vehicle=${vehicle.id}`} className={`${quick} border-border bg-surface`}>
          <Icon name="checklist" className="size-6 text-ok" /><span className="mt-1 text-center">Pre-Trip Check</span>
        </Link>
      </div>

      {data && (
        <section aria-label="Maintenance status" className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h2 className={sectionTitle}>Active Diagnostics &amp; PMS</h2>
            <span className="font-mono text-xs font-bold uppercase text-primary">{alerts.length + data.ok.length} monitored</span>
          </div>
          {alerts.map((d) => <AlertCard key={d.rule.id} d={d} unit={unit} today={today} vehicleId={vehicle.id} />)}
          {data.ok.length > 0 && (
            <Link href={`/schedule?vehicle=${vehicle.id}`} className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4 shadow-sm">
              <span className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-ok-border bg-ok-bg text-ok"><Icon name="check" className="size-5" /></span>
                <span className="flex flex-col">
                  <span className="font-display font-bold">{data.ok.length === 1 ? ruleLabel(data.ok[0].rule) : `${data.ok.length} items on track`}</span>
                  <span className="text-xs font-medium text-muted">Next: {ruleLabel(data.ok[0].rule)} · {gapText(data.ok[0].due, unit, today).replace('Due in', 'in')}</span>
                </span>
              </span>
              <span className="rounded border border-ok-border bg-ok-bg px-2 py-1 font-mono text-[11px] font-bold uppercase text-ok">Safe</span>
            </Link>
          )}
          {!alerts.length && !data.ok.length && !data.needsSetup.length && <p className="px-1 text-sm text-muted">No maintenance rules yet. Add some on the Schedule tab.</p>}
          {data.needsSetup.length > 0 && (
            <div className="flex flex-col gap-2 rounded-2xl border border-info-border bg-info-bg p-4">
              <p className="font-semibold text-info">{data.needsSetup.length} item{data.needsSetup.length === 1 ? ' needs' : 's need'} a last-done date</p>
              <p className="text-sm text-info">{data.needsSetup.map(({ rule }) => ruleLabel(rule)).join(', ')}</p>
              <Link href={`/schedule?vehicle=${vehicle.id}`} className="flex min-h-tap items-center font-semibold text-primary">Add baselines</Link>
            </div>
          )}
        </section>
      )}

      {data && (
        <section aria-label="Recent activity" className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h2 className={sectionTitle}>Recent Field Activity</h2>
            <Link href="/service?view=log" className="flex min-h-tap items-center text-sm font-semibold text-primary">View history</Link>
          </div>
          {data.activity.length === 0 && <p className="px-1 text-sm text-muted">No services or readings logged yet.</p>}
          {data.activity.map((a) => <ActivityCard key={a.key} a={a} unit={unit} />)}
        </section>
      )}

      <Vault vehicle={vehicle} />
      <MileageSheet vehicle={vehicle} latestKm={data?.latestReading?.valueKm ?? null} today={today} dialog={sheet} />
    </div>
  )
}
