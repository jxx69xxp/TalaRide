'use client'
import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Field } from '@/components/ui/Field'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { daysBetween, todayIn } from '@/lib/domain/dates'
import { estimateOdometer } from '@/lib/domain/odometer'
import { formatDistance, fromKm, type Unit } from '@/lib/domain/units'
import type { DueStatus } from '@/lib/domain/due'
import type { PartType, Powertrain, Profile, Vehicle } from '@/lib/domain/types'
import { isIntIn, MAX_ODOMETER } from '@/lib/domain/limits'
import { readingsFor } from '@/lib/local/repo'
import { currentPushSubscription } from '@/lib/push/support'
import { ruleDues, snoozeRule, urgency, type RuleDue } from '@/features/service/queries'
import {
  addCustomRule, clearSnooze, lastLogs, nextTarget, parseInterval, partTypesForRules, ruleLabel, saveBaseline, saveInterval, setRuleActive,
  type IntervalErrors, type LastLog,
} from '@/features/service/schedule'
import { Select, useChosenVehicle, useProfilePrefs, useVehicles } from '@/features/vehicles/shared'

const POWERTRAIN: Record<Powertrain, string> = { gas: 'Gasoline', diesel: 'Diesel', hybrid: 'Hybrid', phev: 'Plug-in hybrid', ev: 'Electric' }

/** Badge, side bar and border per status. */
const LOOK: Record<DueStatus, { label: string; icon: IconName; badge: string; bar: string; border: string }> = {
  overdue: { label: 'Overdue', icon: 'warning', badge: 'border-danger-border bg-danger-bg text-danger', bar: 'bg-danger', border: 'border-2 border-danger-border' },
  due_soon: { label: 'Due soon', icon: 'clock', badge: 'border-accent-border bg-accent-bg text-warn', bar: 'bg-accent', border: 'border border-accent-border' },
  ok: { label: 'Healthy', icon: 'check_circle', badge: 'border-ok-border bg-ok-bg text-ok', bar: 'bg-ok', border: 'border border-border' },
  snoozed: { label: 'Snoozed', icon: 'snooze', badge: 'border-border bg-surface-high text-muted', bar: 'bg-border-strong', border: 'border border-border' },
  needs_setup: { label: 'Needs baseline', icon: 'info', badge: 'border-info-border bg-info-bg text-info', bar: 'bg-info', border: 'border border-info-border' },
  inactive: { label: 'Disabled', icon: 'close', badge: 'border-border bg-surface-high text-muted', bar: 'bg-border', border: 'border border-border' },
}
const ORDER: DueStatus[] = ['overdue', 'due_soon', 'needs_setup', 'ok', 'snoozed', 'inactive']

type Filter = 'all' | 'action' | 'inspections' | 'snoozed'
const isAction = (d: RuleDue) => d.due.status === 'overdue' || d.due.status === 'due_soon'
const matches = (f: Filter, d: RuleDue) =>
  f === 'all' || (f === 'action' && isAction(d)) || (f === 'inspections' && d.rule.kind === 'inspect') || (f === 'snoozed' && d.due.status === 'snoozed')

const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const label = 'font-mono text-xs font-semibold uppercase text-muted'

/** "10,000 km / 6 mos" */
const cycleText = (r: RuleDue['rule'], unit: Unit) =>
  [r.intervalDistanceKm != null && formatDistance(r.intervalDistanceKm, unit), r.intervalMonths != null && `${r.intervalMonths} mo${r.intervalMonths === 1 ? '' : 's'}`]
    .filter(Boolean).join(' / ') || 'No interval'

/** Distance and days left (negative = past due) for a rule, from the best odometer we have. */
const gaps = ({ due }: RuleDue, today: string) => {
  const odo = due.estimatedOdometerKm ?? due.lastDoneOdometerKm
  return {
    km: due.nextDueOdometerKm != null && odo != null ? due.nextDueOdometerKm - odo : null,
    days: due.nextDueDate ? daysBetween(today, due.nextDueDate) : null,
  }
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

function IntervalForm({ initM, initD, onSubmit, unit, busy, cta }: {
  initM: string; initD: string; unit: Unit; busy: boolean; cta: string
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
      <div className="grid grid-cols-2 gap-2">
        <Field label={`Every (${unit})`} inputMode="numeric" value={d} onChange={(e) => setD(e.target.value)} error={errs.distance} />
        <Field label="Or every (months)" inputMode="numeric" value={m} onChange={(e) => setM(e.target.value)} error={errs.months} />
      </div>
      <Button type="submit" disabled={busy}>{cta}</Button>
    </form>
  )
}

function BaselineForm({ rule, unit, today, busy, onSubmit }: {
  rule: RuleDue['rule']; unit: Unit; today: string; busy: boolean; onSubmit: (on: string, odo: number) => void
}) {
  const [on, setOn] = useState(rule.baselineOn ?? today)
  const [odo, setOdo] = useState(rule.baselineOdometerKm != null ? String(fromKm(rule.baselineOdometerKm, unit)) : '')
  const [err, setErr] = useState<string | null>(null)
  return (
    <form noValidate className="flex flex-col gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (!on) return setErr('Pick the date it was last done')
      if (!isIntIn(odo, 0, MAX_ODOMETER)) return setErr('Enter a whole number from 0 to 2,000,000')
      setErr(null); onSubmit(on, Number(odo))
    }}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Last done on" type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} />
        <Field label={`Odometer then (${unit})`} inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} error={err} />
      </div>
      <Button type="submit" disabled={busy}>Save last done</Button>
    </form>
  )
}

/** Small popover menu under a trigger button. */
function Menu({ label: name, trigger, open, setOpen, children, up }: {
  label: string; trigger: React.ReactNode; open: boolean; setOpen: (o: boolean) => void; children: React.ReactNode; up?: boolean
}) {
  return (
    <div className="relative">
      <button type="button" aria-label={name} aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-12 items-center gap-1 rounded-xl border border-border bg-surface-high px-3.5 text-sm font-semibold active:scale-95">
        {trigger}
      </button>
      {open && (
        <div role="menu" className={`absolute right-0 z-30 flex w-52 flex-col gap-0.5 rounded-xl border border-border bg-surface p-1 shadow-xl ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
          {children}
        </div>
      )}
    </div>
  )
}
const menuItem = 'flex min-h-tap w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-surface-high'

function RuleCard({ item, unit, today, log }: { item: RuleDue; unit: Unit; today: string; log?: LastLog }) {
  const db = useUserDb()
  const { id: owner } = useUser()
  const { rule, due } = item
  const look = LOOK[due.status]
  const [panel, setPanel] = useState<'interval' | 'baseline' | 'snoozeDate' | null>(null)
  const [menu, setMenu] = useState<'snooze' | 'more' | null>(null)
  const [until, setUntil] = useState('')
  const { busy, error, run } = useRun()
  const close = () => setPanel(null)
  const snooze = (to: string) => { setMenu(null); void run(() => snoozeRule(db, owner, rule.id, to)) }
  const { km, days } = gaps(item, today)
  const inspect = rule.kind === 'inspect'
  const logHref = `/service/new?rule=${rule.id}`
  const tomorrow = plusDays(today, 1)

  const gapText = due.status === 'overdue'
    ? (km != null && km <= 0 ? `Exceeded by ${formatDistance(-km, unit)}` : days != null ? `Overdue by ${-days} day${days === -1 ? '' : 's'}` : 'Overdue')
    : km != null && days != null ? `In ${formatDistance(km, unit)} · ${days} days`
      : km != null ? `In ${formatDistance(km, unit)}` : days != null ? `In ${days} days` : '—'
  const nextText = [due.nextDueOdometerKm != null && formatDistance(due.nextDueOdometerKm, unit), due.nextDueDate && longDate(due.nextDueDate)].filter(Boolean).join(' · ')

  return (
    <article className={`relative overflow-hidden rounded-2xl bg-surface p-4 shadow-sm ${look.border} ${due.status === 'snoozed' || due.status === 'inactive' ? 'opacity-90' : ''}`}>
      <div aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${look.bar}`} />
      <div className="mb-2 flex items-start justify-between gap-2 pl-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-bold uppercase tracking-wider ${look.badge}`}>
              <Icon name={look.icon} className="size-3.5" /> {look.label}
            </span>
            <span className={label}>{inspect ? 'Inspection' : 'Replacement'}</span>
          </div>
          <h2 className="mt-1.5 font-display text-lg font-bold">{ruleLabel(rule)}</h2>
        </div>
        {due.status === 'snoozed' ? (
          <button type="button" disabled={busy} onClick={() => void run(() => clearSnooze(db, owner, rule.id))}
            className="min-h-tap shrink-0 rounded-lg border border-border bg-surface px-3 font-mono text-xs font-semibold shadow-sm active:scale-95">
            Resume
          </button>
        ) : (
          <Menu label={`More actions for ${ruleLabel(rule)}`} open={menu === 'more'} setOpen={(o) => setMenu(o ? 'more' : null)}
            trigger={<Icon name="more_vert" className="size-5" />}>
            <Link href={logHref} role="menuitem" className={menuItem}><Icon name="build" className="size-4" /> Log service now</Link>
            <button type="button" role="menuitem" className={menuItem} onClick={() => { setMenu(null); setPanel('interval') }}><Icon name="tune" className="size-4" /> Edit interval</button>
            <button type="button" role="menuitem" className={menuItem} onClick={() => { setMenu(null); setPanel('baseline') }}><Icon name="event" className="size-4" /> Set last done</button>
            <button type="button" role="menuitem" className={menuItem} disabled={busy}
              onClick={() => { setMenu(null); void run(() => setRuleActive(db, owner, rule.id, !rule.active)) }}>
              <Icon name={rule.active ? 'close' : 'check'} className="size-4" /> {rule.active ? 'Disable rule' : 'Enable rule'}
            </button>
          </Menu>
        )}
      </div>

      {due.status === 'snoozed' ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-low p-3 pl-3 text-sm">
          <span className="flex items-center gap-2 text-muted">
            <Icon name="event" className="size-4" /> Alerts silenced until <strong className="font-semibold text-text">{longDate(rule.snoozedUntil!)}</strong>
          </span>
          <span className="shrink-0 font-mono text-xs font-semibold text-muted">{daysBetween(today, rule.snoozedUntil!)}d left</span>
        </div>
      ) : due.status === 'needs_setup' ? (
        <p className="mb-3 rounded-xl border border-border bg-surface-low p-3 pl-3 text-sm text-muted">
          Cycle {cycleText(rule, unit)}. Tell TalaRide when this was last done, or log it, to start the countdown.
        </p>
      ) : (
        <div className={`grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface-low p-3 ${isAction(item) ? 'mb-4' : ''}`}>
          <div className="flex min-w-0 flex-col">
            <span className={label}>Rule cycle</span>
            <span className="text-sm font-bold">{cycleText(rule, unit)}</span>
          </div>
          <div className="flex min-w-0 flex-col text-right">
            {due.status === 'ok' || due.status === 'inactive' ? (<>
              <span className="font-mono text-xs font-bold uppercase text-ok">{km != null ? 'Headroom' : 'Next due'}</span>
              <span className="font-mono text-[15px] font-bold text-ok">{km != null ? formatDistance(km, unit) : nextText || '—'}</span>
            </>) : (<>
              <span className={`font-mono text-xs font-bold uppercase ${due.status === 'overdue' ? 'text-danger' : 'text-warn'}`}>{due.status === 'overdue' ? 'Status gap' : 'Next due'}</span>
              <span className={`font-mono text-[15px] font-bold ${due.status === 'overdue' ? 'text-danger' : 'text-text'}`}>{gapText}</span>
            </>)}
          </div>
          <div className="col-span-2 mt-1 flex min-w-0 flex-col border-t border-border pt-1">
            <span className={label}>{log ? 'Previous log' : 'Last done'}</span>
            <span className="truncate text-sm font-medium">
              {log ? `${longDate(log.date)} @ ${formatDistance(log.odometerKm, unit)}${log.shopName ? ` (${log.shopName})` : ''}`
                : due.lastDoneOn ? `${longDate(due.lastDoneOn)}${due.lastDoneOdometerKm != null ? ` @ ${formatDistance(due.lastDoneOdometerKm, unit)}` : ''} (baseline you entered)` : '—'}
            </span>
            {(due.status === 'ok' || due.status === 'inactive') && nextText && <span className="text-xs text-muted">Due at {nextText}</span>}
          </div>
        </div>
      )}

      {due.status === 'needs_setup' && (
        <div className="flex items-center gap-2 pl-2">
          <button type="button" onClick={() => setPanel(panel === 'baseline' ? null : 'baseline')}
            className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-text shadow-sm active:scale-95">
            <Icon name="event" className="size-5" /> Set last done
          </button>
          <Link href={logHref} className="flex min-h-12 items-center rounded-xl border border-border bg-surface-high px-3.5 text-sm font-semibold active:scale-95">Log it</Link>
        </div>
      )}

      {isAction(item) && (
        <div className="flex items-center gap-2 pl-2">
          <Link href={logHref}
            className={`flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold shadow-sm active:scale-95 ${
              due.status === 'overdue' ? 'bg-primary text-primary-text' : 'border border-accent-border bg-accent-bg text-warn'}`}>
            <Icon name={inspect ? 'checklist' : 'check_circle'} className="size-5" /> {inspect ? 'Mark Inspected' : 'Mark Done'}
          </Link>
          <Menu label={`Snooze ${ruleLabel(rule)}`} up open={menu === 'snooze'} setOpen={(o) => setMenu(o ? 'snooze' : null)}
            trigger={<><Icon name="snooze" className="size-[18px]" /> Snooze <Icon name="expand_more" className="size-4" /></>}>
            <button type="button" role="menuitem" className={menuItem} disabled={busy} onClick={() => snooze(plusDays(today, 7))}>+ 7 days</button>
            <button type="button" role="menuitem" className={menuItem} disabled={busy} onClick={() => snooze(plusDays(today, 14))}>+ 14 days</button>
            <button type="button" role="menuitem" className={menuItem} onClick={() => { setMenu(null); setPanel('snoozeDate') }}>Pick a date…</button>
          </Menu>
        </div>
      )}

      {panel && (
        <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-surface-low p-3">
          {panel === 'interval' && (
            <IntervalForm cta="Save interval" unit={unit} busy={busy}
              initM={rule.intervalMonths ? String(rule.intervalMonths) : ''}
              initD={rule.intervalDistanceKm ? String(fromKm(rule.intervalDistanceKm, unit)) : ''}
              onSubmit={(m, d) => void run(() => saveInterval(db, owner, rule.id, unit, m, d), close)} />
          )}
          {panel === 'baseline' && (
            <BaselineForm rule={rule} unit={unit} today={today} busy={busy}
              onSubmit={(on, odo) => void run(() => saveBaseline(db, owner, rule, unit, on, odo), close)} />
          )}
          {panel === 'snoozeDate' && (
            <form noValidate className="flex flex-col gap-2" onSubmit={(e) => {
              e.preventDefault()
              if (!until || until < tomorrow) return
              void run(() => snoozeRule(db, owner, rule.id, until), close)
            }}>
              <Field label="Snooze until" type="date" min={tomorrow} value={until} onChange={(e) => setUntil(e.target.value)}
                error={until && until < tomorrow ? `Pick ${tomorrow} or later` : null} />
              <Button type="submit" disabled={busy || !until}>Snooze</Button>
            </form>
          )}
          <button type="button" onClick={close} className="min-h-tap text-sm font-semibold text-muted">Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 pl-2 text-sm text-danger">{error}</p>}
    </article>
  )
}

function AddRuleDialog({ vehicle, today }: { vehicle: Vehicle; today: string }) {
  const db = useUserDb()
  const { id: owner } = useUser()
  const { id: vehicleId, unit } = vehicle
  // Title suggestions: this vehicle's kind of parts only (no bike parts on cars, car parts on bikes, ICE parts on EVs).
  const parts = useLiveQuery(async () => partTypesForRules(((await db.table('part_types').toArray()) as PartType[]).filter((p) => !p.deletedAt),
    vehicle.powertrain, vehicle.bodyType).sort((a, b) => a.name.localeCompare(b.name)), [db, vehicle.powertrain, vehicle.bodyType]) ?? []
  const ref = useRef<HTMLDialogElement>(null)
  const [title, setTitle] = useState('')
  const [km, setKm] = useState('')
  const [months, setMonths] = useState('')
  const [kind, setKind] = useState<'replace' | 'inspect'>('replace')
  const [on, setOn] = useState('')
  const [odo, setOdo] = useState('')
  const [errs, setErrs] = useState<IntervalErrors & { title?: string; baseline?: string }>({})
  const { busy, error, run } = useRun()
  const reset = () => { setTitle(''); setKm(''); setMonths(''); setKind('replace'); setOn(''); setOdo(''); setErrs({}) }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const iv = parseInterval(months, km)
    const next: typeof errs = iv.ok ? {} : { ...iv.errors }
    if (!title.trim()) next.title = 'Give the rule a title'
    if ((on || odo) && !(on && isIntIn(odo, 0, MAX_ODOMETER))) next.baseline = 'Set both the date and the odometer, or leave both empty'
    setErrs(next)
    if (Object.keys(next).length || !iv.ok) return
    void run(() => addCustomRule(db, owner, vehicleId, unit, {
      title, kind, months: iv.months, distance: iv.distance, baselineOn: on || null, baselineOdometer: on ? Number(odo) : null,
    }), () => { ref.current?.close(); reset() })
  }

  return (<>
    <button type="button" onClick={() => ref.current?.showModal()}
      className="mt-6 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-accent-border bg-surface font-display font-bold text-primary shadow-sm active:scale-[0.98]">
      <Icon name="add_circle" className="size-6" /> Add Custom Maintenance Rule
    </button>
    <dialog ref={ref} aria-labelledby="new-rule-title"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-surface p-4 text-text shadow-2xl backdrop:bg-inverse/40 backdrop:backdrop-blur-sm">
      <div className="mb-2 flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-accent-bg text-primary"><Icon name="add" className="size-5" /></span>
          <h3 id="new-rule-title" className="font-display text-lg font-bold">New Maintenance Rule</h3>
        </div>
        <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="flex size-tap items-center justify-center rounded-full bg-surface-high text-muted">
          <Icon name="close" className="size-4" />
        </button>
      </div>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Rule title" placeholder="e.g. Differential fluid flush" list="rule-parts" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} error={errs.title} />
        <datalist id="rule-parts">{parts.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        <div className="grid grid-cols-2 gap-2">
          <Field label={`Interval (${unit})`} inputMode="numeric" placeholder="20000" value={km} onChange={(e) => setKm(e.target.value)} error={errs.distance} />
          <Field label="Or time (months)" inputMode="numeric" placeholder="12" value={months} onChange={(e) => setMonths(e.target.value)} error={errs.months} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Last done on (optional)" type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} />
          <Field label={`Odometer then (${unit})`} inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} error={errs.baseline} />
        </div>
        <Select label="Category" value={kind} onChange={(e) => setKind(e.target.value as 'replace' | 'inspect')}>
          <option value="replace">Replacement component</option>
          <option value="inspect">Inspection &amp; measurement</option>
        </Select>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="mt-2 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => ref.current?.close()}>Cancel</Button>
          <Button type="submit" className="flex-1" disabled={busy}>Create Rule</Button>
        </div>
      </form>
    </dialog>
  </>)
}

/** Real reminder state: push on this device, email backup, lead time. */
function AlertBanner({ unit, lead }: { unit: Unit; lead: { days: number; distanceKm: number } }) {
  const db = useUserDb()
  const { local } = useUser()
  const [push, setPush] = useState<boolean | null>(null)
  const email = useLiveQuery(async () => ((await db.table('profiles').toCollection().first()) as Profile | undefined)?.notifyEmail, [db])
  useEffect(() => { if (!local) currentPushSubscription().then((s) => setPush(!!s)).catch(() => setPush(false)) }, [local])
  const title = local ? 'Reminders need an account' : push ? 'Web Push alerts active' : push === false ? 'Web Push alerts off on this device' : 'Checking alerts…'
  const sub = local ? 'Sign in to get push and email reminders'
    : `${lead.days} days or ${formatDistance(lead.distanceKm, unit)} advance notice${email ? ' · email backup on' : ''}`
  return (
    <section className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 shadow-sm">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-bg text-primary"><Icon name="bell" className="size-[18px]" /></span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{title}</p>
          <p className="truncate font-mono text-xs text-muted">{sub}</p>
        </div>
      </div>
      <Link href={local ? '/sign-in' : '/settings'} className="flex min-h-tap shrink-0 items-center rounded-lg border border-border bg-surface-high px-3 font-mono text-xs font-medium active:scale-95">
        Adjust
      </Link>
    </section>
  )
}

function Header({ vehicle, dues, odoKm, projected, count, onSwitch }: {
  vehicle: Vehicle; dues: RuleDue[]; odoKm: number | null; projected: boolean; count: number; onSwitch: () => void
}) {
  const unit = vehicle.unit
  const t = nextTarget(dues, odoKm)
  const tone = t?.pct == null ? 'border-border bg-surface-high text-muted' : t.pct >= 100 ? 'border-danger-border bg-danger-bg text-danger'
    : t.pct >= 80 ? 'border-accent-border bg-accent-bg text-warn' : 'border-ok-border bg-ok-bg text-ok'
  const km = (n: number) => fromKm(n, unit).toLocaleString('en-PH')
  return (
    <section className="relative mb-4 overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-accent-bg blur-2xl" />
      <div className="relative flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-1">
            <span className="rounded border border-accent-border bg-accent-bg px-2 py-0.5 font-mono text-xs font-bold uppercase tracking-wider text-warn">{POWERTRAIN[vehicle.powertrain]}</span>
            {vehicle.plate && <span className="rounded border border-border bg-surface-high px-2 py-0.5 font-mono text-xs font-semibold uppercase">{vehicle.plate}</span>}
            <span className="truncate text-xs text-muted">{vehicle.nickname}</span>
          </div>
          <h1 className="truncate font-display text-[22px] font-semibold tracking-tight">
            {[vehicle.year, vehicle.brand, vehicle.model, vehicle.variant].filter(Boolean).join(' ')}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
            <span>Odometer:</span>
            <span className="font-mono text-[15px] font-bold text-primary">{odoKm != null ? formatDistance(odoKm, unit) : '—'}</span>
            {projected && <span>(est.)</span>}
            {t && (<><span aria-hidden className="text-border-strong">·</span><span>Next target:</span>
              <span className="font-mono text-[15px] font-bold text-text">{formatDistance(t.nextKm, unit)}</span></>)}
          </p>
        </div>
        {count > 1 && (
          <button type="button" aria-label="Switch vehicle" onClick={onSwitch}
            className="flex size-tap shrink-0 items-center justify-center rounded-xl border border-border bg-surface-high shadow-sm active:scale-95">
            <Icon name="swap" className="size-[22px]" />
          </button>
        )}
      </div>
      <div className="relative mt-4 rounded-xl border border-border bg-surface-low p-3">
        {t ? (<>
          <div className="mb-2 flex items-center justify-between gap-1 font-mono text-[11px] font-semibold">
            <span>PREV ({km(t.prevKm)} {unit.toUpperCase()})</span>
            {odoKm != null && <span className={`rounded border px-1.5 py-0.5 font-bold ${tone}`}>{km(odoKm)} {unit.toUpperCase()} NOW</span>}
            <span>TARGET ({km(t.nextKm)} {unit.toUpperCase()})</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-border p-px" role="progressbar" aria-label={`Progress to ${ruleLabel(t.rule)}`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.pct == null ? undefined : Math.round(t.pct)}>
            <div className="h-full rounded-full bg-gradient-to-r from-ok via-accent to-danger" style={{ width: `${t.pct ?? 0}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted">Next: {ruleLabel(t.rule)}</p>
        </>) : (
          <p className="text-sm text-muted">Set when a rule was last done, with its odometer, to see your next target here.</p>
        )}
      </div>
    </section>
  )
}

function Schedule() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const { tz, lead } = useProfilePrefs()
  const today = todayIn(tz)
  const param = useSearchParams().get('vehicle')
  const { vehicle, sorted, choose } = useChosenVehicle(vehicles)
  const [filter, setFilter] = useState<Filter>('all')
  // A link like /schedule?vehicle=… picks that vehicle (and remembers it, like the dashboard).
  useEffect(() => { if (param && vehicles?.some((v) => v.id === param)) choose(param) }, [param, vehicles]) // eslint-disable-line react-hooks/exhaustive-deps

  const data = useLiveQuery(async () => {
    if (!vehicle) return undefined
    const dues = await ruleDues(db, vehicle.id, today, lead)
    const logs = await lastLogs(db, dues.map((d) => d.rule.id))
    const readings = (await readingsFor(db, vehicle.id)).filter((r) => !r.deleted && !r.flaggedLower)
    return { dues, logs, est: estimateOdometer(readings, today) }
  }, [db, vehicle?.id, today, lead.days, lead.distanceKm])

  if (!vehicles || (vehicle && !data)) return <p className="text-muted">Loading…</p>
  if (!vehicle) return <EmptyState title="No vehicles yet"><Link href="/vehicles/new" className="text-primary">Add a vehicle</Link> first.</EmptyState>
  const { dues, logs, est } = data!
  const sortKey = (d: RuleDue) => ORDER.indexOf(d.due.status)
  const u = (d: RuleDue) => urgency(d.due, today, lead)
  const list = [...dues].sort((a, b) => sortKey(a) - sortKey(b)
    || (a.due.status === 'overdue' ? u(b) - u(a) : a.due.status === 'due_soon' ? u(a) - u(b) : 0))
  const shown = list.filter((d) => matches(filter, d))
  const chips: [Filter, string, number][] = [
    ['all', 'All Rules', dues.length], ['action', 'Action Needed', dues.filter(isAction).length],
    ['inspections', 'Inspections', dues.filter((d) => d.rule.kind === 'inspect').length], ['snoozed', 'Snoozed', dues.filter((d) => d.due.status === 'snoozed').length],
  ]
  const next = () => { const i = sorted!.findIndex((v) => v.id === vehicle.id); choose(sorted![(i + 1) % sorted!.length].id) }

  return (
    <div className="flex flex-col pb-6">
      <Header vehicle={vehicle} dues={dues} odoKm={est.valueKm} projected={est.projected} count={vehicles.length} onSwitch={next} />
      <AlertBanner unit={vehicle.unit} lead={lead} />

      <div className="-mx-4 mb-4 flex items-center gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filter rules">
        {chips.map(([f, name, n]) => {
          const on = filter === f
          return (
            <button key={f} type="button" aria-pressed={on} onClick={() => setFilter(f)}
              className={`flex min-h-tap shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm shadow-sm transition ${on ? 'bg-inverse font-semibold text-inverse-text' : 'border border-border bg-surface'}`}>
              {f === 'action' && <span aria-hidden className="size-2 rounded-full bg-danger" />}
              {name}
              <span className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-bold ${on ? 'bg-inverse-text/25' : f === 'action' && n ? 'bg-danger-bg text-danger' : 'bg-surface-high text-muted'}`}>{n}</span>
            </button>
          )
        })}
      </div>

      <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-accent-border bg-accent-bg p-3">
        <Icon name="info" className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="text-sm leading-snug">
          Starting intervals are TalaRide&apos;s general defaults for a <span className="font-semibold">{POWERTRAIN[vehicle.powertrain].toLowerCase()} vehicle</span>, not
          your owner&apos;s manual. Edit any rule to match it. Due dates recalculate the moment you log a service.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        {dues.length === 0 && <EmptyState title="No rules yet">Add a rule to start tracking.</EmptyState>}
        {dues.length > 0 && shown.length === 0 && <p className="py-6 text-center text-sm text-muted">No rules match this filter.</p>}
        {shown.map((d) => <RuleCard key={d.rule.id} item={d} unit={vehicle.unit} today={today} log={logs.get(d.rule.id)} />)}
      </div>

      <AddRuleDialog vehicle={vehicle} today={today} />
    </div>
  )
}

export default function SchedulePage() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Schedule /></Suspense>
}
