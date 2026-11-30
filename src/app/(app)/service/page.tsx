'use client'
import { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { EmptyState } from '@/components/ui/EmptyState'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useUserDb } from '@/components/UserDbProvider'
import { addMonths, daysBetween, todayIn } from '@/lib/domain/dates'
import { formatDistance } from '@/lib/domain/units'
import type { Attachment, OdometerReading, PartType, Powertrain, Shop, Vehicle } from '@/lib/domain/types'
import { useChosenVehicle, useProfilePrefs, useVehicles } from '@/features/vehicles/shared'
import {
  PART_CATEGORIES, categoryOfPart, historyFor, partHistories, ruleDues,
  type PartCategory, type PartHistory, type PartReplacement, type RuleDue,
} from '@/features/service/queries'
import { historyCsv } from '@/features/service/csv'
import { StorageBanner } from '@/features/service/StorageBanner'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
const POWERTRAIN: Record<Powertrain, string> = { gas: 'Gasoline', diesel: 'Diesel', hybrid: 'Hybrid', phev: 'Plug-in hybrid', ev: 'Electric' }
const CAT_ICON: Record<PartCategory, IconName> = { brakes: 'disc', fluids: 'fuel', electrical: 'bolt', tires: 'car', other: 'build' }
const chip = (on: boolean) => `min-h-tap shrink-0 rounded-full px-4 font-mono text-xs font-semibold transition ${
  on ? 'bg-primary text-primary-text shadow-sm' : 'border border-border bg-surface text-muted'}`
const badge = 'shrink-0 rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wide'

type Status = { label: string; tone: string } | null

/** Warranty still running at today / the current odometer, as text; null when none recorded or both ran out. */
const warrantyLeft = (r: PartReplacement, today: string, odoKm: number | null, unit: Vehicle['unit']): string | null => {
  const { warrantyMonths: m, warrantyDistanceKm: d } = r.item
  const parts: string[] = []
  if (m) {
    const days = daysBetween(today, addMonths(r.event.date, m))
    if (days > 0) parts.push(days >= 60 ? `${Math.floor(days / 30)} mos.` : `${days} days`)
  }
  if (d && odoKm != null) {
    const km = r.event.odometerKm + d - odoKm
    if (km > 0) parts.push(formatDistance(km, unit))
  }
  return parts.length ? `${parts.join(' / ')} warranty left` : m || d ? 'Warranty ended' : null
}

/** Badge from the part's schedule rule first (overdue / due soon / due in), else an active warranty. */
const statusOf = (dues: RuleDue[], warranty: string | null, odoKm: number | null, unit: Vehicle['unit']): Status => {
  const due = dues.find((d) => d.due.status === 'overdue') ?? dues.find((d) => d.due.status === 'due_soon') ?? dues.find((d) => d.due.status === 'ok')
  if (due?.due.status === 'overdue') return { label: 'Overdue', tone: 'border-danger-border bg-danger-bg text-danger' }
  if (due?.due.status === 'due_soon') return { label: 'Due soon', tone: 'border-accent-border bg-accent-bg text-warn' }
  const next = due?.due.nextDueOdometerKm
  if (next != null && odoKm != null && next > odoKm) return { label: `Due in ${formatDistance(next - odoKm, unit)}`, tone: 'border-border bg-surface-high text-muted' }
  if (warranty && !warranty.startsWith('Warranty ended')) return { label: 'Active warranty', tone: 'border-ok-border bg-ok-bg text-ok' }
  return null
}

function ServiceAndParts() {
  const sp = useSearchParams()
  const router = useRouter()
  const db = useUserDb()
  const vehicles = useVehicles()
  const { vehicle: chosen, sorted, choose } = useChosenVehicle(vehicles)
  const { tz, lead } = useProfilePrefs()
  const today = todayIn(tz)

  const vehicle = vehicles?.find((v) => v.id === sp.get('vehicle')) ?? chosen
  const view = sp.get('view') === 'log' ? 'log' : 'summary'
  const cat = (sp.get('cat') ?? 'all') as PartCategory | 'all'
  const partFilter = sp.get('part') ?? ''
  const shopFilter = sp.get('shop') ?? ''
  const kind = (sp.get('category') ?? '') as '' | 'maintenance' | 'repair'
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString())
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    router.replace(`/service?${next}`, { scroll: false })
  }

  // Re-query when service rows change (a new log, an edit, or a sync).
  const stamp = useLiveQuery(async () => {
    const latest = async (t: string) => ((await db.table(t).toArray()) as { updatedAt: string }[]).reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '')
    return `${await latest('service_events')}|${await latest('service_items')}|${await latest('service_rules')}`
  }, [db])
  const vid = vehicle?.id
  const parts = useLiveQuery(async () => (vid ? partHistories(db, vid) : []), [db, vid, stamp])
  const events = useLiveQuery(async () => (vid ? historyFor(db, { vehicleId: vid, shopId: shopFilter || undefined, category: kind || undefined, limit: Infinity }) : []),
    [db, vid, shopFilter, kind, stamp])
  const dues = useLiveQuery(async () => (vid ? ruleDues(db, vid, today, lead) : []), [db, vid, today, lead.days, lead.distanceKm, stamp])
  const odoKm = useLiveQuery(async () => {
    if (!vid) return null
    const rs = ((await db.table('odometer_readings').where('vehicleId').equals(vid).toArray()) as OdometerReading[]).filter((r) => !r.deletedAt && !r.flaggedLower)
    return rs.reduce<number | null>((m, r) => (m == null || r.valueKm > m ? r.valueKm : m), null)
  }, [db, vid, stamp])
  const partTypes = useLiveQuery(async () => (await db.table('part_types').toArray()) as PartType[], [db])
  const shops = useLiveQuery(async () => ((await db.table('shops').toArray()) as Shop[]).filter((s) => !s.deletedAt).sort((a, b) => a.name.localeCompare(b.name)), [db]) ?? []
  const photoCounts = useLiveQuery(async () => {
    const m = new Map<string, number>()
    for (const a of (await db.table('attachments').toArray()) as Attachment[]) {
      if (!a.deletedAt && a.parentType === 'service_event') m.set(a.parentId, (m.get(a.parentId) ?? 0) + 1)
    }
    return m
  }, [db]) ?? new Map<string, number>()

  const names = useMemo(() => new Map((partTypes ?? []).map((p) => [p.id, p.name])), [partTypes])
  const needle = q.trim().toLowerCase()
  const matches = (...xs: (string | null | undefined)[]) => !needle || xs.some((x) => x?.toLowerCase().includes(needle))

  const shownParts = (parts ?? []).filter((p) => (cat === 'all' || p.category === cat) && (!partFilter || p.partTypeId === partFilter)
    && (!shopFilter || p.entries.some((e) => e.event.shopId === shopFilter))
    && matches(p.name, ...p.entries.flatMap((e) => [e.item.partBrand, e.item.partNumber, e.item.description, e.shopName, e.event.notes])))
  const shownEvents = (events ?? []).filter(({ event: e, items, shopName }) =>
    (cat === 'all' || items.some((i) => categoryOfPart(names.get(i.partTypeId) ?? '') === cat))
    && (!partFilter || items.some((i) => i.partTypeId === partFilter))
    && matches(shopName, e.notes, ...items.flatMap((i) => [names.get(i.partTypeId), i.partBrand, i.partNumber, i.description])))
  const filtered = cat !== 'all' || !!needle || !!partFilter || !!shopFilter || !!kind
  const reset = () => { setQ(''); set({ cat: null, part: null, shop: null, category: null }) }

  const exportCsv = () => {
    if (!vehicle) return
    const url = URL.createObjectURL(new Blob([historyCsv(shownEvents, names, vehicle.unit)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `talaride-${vehicle.nickname.replace(/[^\w-]+/g, '-').toLowerCase()}-history-${today}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!vehicle) return (
    <EmptyState title="No vehicles yet">
      <Link href="/vehicles/new" className="font-semibold text-primary">Add your first vehicle</Link> to start your service history.
    </EmptyState>
  )

  const unit = vehicle.unit
  return (
    <div className="flex flex-col gap-4">
      {/* Vehicle identity */}
      <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-accent-border bg-accent-bg text-primary"><Icon name="car" className="size-6" /></span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-display text-lg font-semibold">{vehicle.year ? `${vehicle.year} ` : ''}{vehicle.brand} {vehicle.model}</span>
              <span className="truncate font-mono text-xs uppercase tracking-wider text-muted">
                {[vehicle.plate, odoKm != null ? `Current: ${formatDistance(odoKm, unit)}` : 'No odometer yet'].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
          <span className="shrink-0 rounded border border-border bg-surface-high px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide">{POWERTRAIN[vehicle.powertrain]}</span>
        </div>
        {(sorted?.length ?? 0) > 1 && (
          <label className="mt-2 flex items-center gap-2 text-sm">
            <span className="text-muted">Vehicle</span>
            <select value={vehicle.id} onChange={(e) => { choose(e.target.value); set({ vehicle: e.target.value }) }}
              className="min-h-tap flex-1 rounded-lg border border-border-strong bg-surface px-2">
              {sorted!.map((v) => <option key={v.id} value={v.id}>{v.nickname}</option>)}
            </select>
          </label>
        )}
      </div>

      <StorageBanner />

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-2xl font-bold">Parts &amp; Replacement History</h1>
          <Link href={`/service/new?vehicle=${vehicle.id}`} aria-label="Log a service"
            className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface shadow-sm"><Icon name="add" /></Link>
        </div>
        <p className="text-sm text-muted">When each part was last replaced, and every service you&apos;ve logged.</p>
      </div>

      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parts and services"
          placeholder="When was X replaced? (e.g. Battery, Brake pads, Oil)"
          className="h-12 w-full rounded-xl border border-border bg-surface pl-11 pr-10 shadow-sm outline-none placeholder:text-muted/70 focus:border-accent focus:ring-2 focus:ring-accent/25" />
        {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center text-muted"><Icon name="close" className="size-5" /></button>}
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Part category">
        <button type="button" aria-pressed={cat === 'all'} onClick={() => set({ cat: null })} className={chip(cat === 'all')}>All Parts</button>
        {PART_CATEGORIES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={cat === k} onClick={() => set({ cat: k })} className={chip(cat === k)}>{label}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Shop" value={shopFilter} onChange={(e) => set({ shop: e.target.value || null })} className="min-h-tap rounded-lg border border-border bg-surface px-2 text-sm">
          <option value="">All shops</option>{shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select aria-label="Service type" value={kind} onChange={(e) => set({ category: e.target.value || null })} className="min-h-tap rounded-lg border border-border bg-surface px-2 text-sm">
          <option value="">Maintenance &amp; repair</option><option value="maintenance">Maintenance</option><option value="repair">Repair</option>
        </select>
        {partFilter && (
          <button type="button" onClick={() => set({ part: null })} className="col-span-2 flex min-h-tap items-center justify-between rounded-lg border border-accent-border bg-accent-bg px-3 text-sm font-semibold text-warn">
            Part: {names.get(partFilter) ?? 'Selected part'} <Icon name="close" className="size-4" />
          </button>
        )}
      </div>

      <div className="flex rounded-xl bg-surface-high p-1" role="tablist" aria-label="View">
        {(['summary', 'log'] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => set({ view: v === 'log' ? 'log' : null })}
            className={`flex min-h-tap flex-1 items-center justify-center gap-1.5 rounded-lg font-display text-sm font-semibold transition ${view === v ? 'bg-surface shadow-sm' : 'text-muted'}`}>
            <Icon name={v === 'summary' ? 'check_circle' : 'history'} className={`size-[18px] ${view === v && v === 'summary' ? 'text-primary' : ''}`} />
            {v === 'summary' ? 'Last Replaced Summary' : 'Chronological Log'}
          </button>
        ))}
      </div>

      {view === 'summary' ? (
        !parts ? <p className="text-muted">Loading…</p>
          : shownParts.length === 0 ? <Empty filtered={filtered} reset={reset} />
          : <div className="flex flex-col gap-4">
            {shownParts.map((p) => (
              <PartCard key={p.partTypeId} p={p} vehicle={vehicle} today={today} odoKm={odoKm ?? null}
                dues={(dues ?? []).filter((d) => d.rule.partTypeId === p.partTypeId)}
                open={open === p.partTypeId} toggle={() => setOpen(open === p.partTypeId ? null : p.partTypeId)} />
            ))}
          </div>
      ) : (
        !events ? <p className="text-muted">Loading…</p> : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
                Full service chronology ({shownEvents.length} {shownEvents.length === 1 ? 'session' : 'sessions'})
              </span>
              <button type="button" onClick={exportCsv} disabled={!shownEvents.length}
                className="flex min-h-tap items-center gap-1 font-mono text-[11px] font-semibold text-primary disabled:opacity-50">
                <Icon name="download" className="size-4" /> Export CSV
              </button>
            </div>
            {shownEvents.length === 0 ? <Empty filtered={filtered} reset={reset} /> : shownEvents.map(({ event: e, items, shopName }, idx) => {
              const photos = photoCounts.get(e.id) ?? 0
              return (
                <Link key={e.id} href={`/service/detail?id=${e.id}`} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-display text-lg font-semibold">
                        {items.length === 1 ? names.get(items[0].partTypeId) ?? items[0].description : `${items.length} items`} · <span className="capitalize">{e.category}</span>
                      </span>
                      <span className="text-xs text-muted">{shopName ?? 'No shop recorded'}</span>
                    </div>
                    <span className={`shrink-0 rounded px-2.5 py-1 font-mono text-[11px] font-bold ${idx === 0 ? 'bg-primary text-primary-text' : 'border border-border bg-surface-high'}`}>
                      {formatDistance(e.odometerKm, unit).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                    <Icon name="event" className="size-3.5" /><span>{fmtDate(e.date)}</span><span>·</span>
                    <span className="font-semibold text-text">Total: {php(e.total)}</span>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-low p-2.5 text-sm">
                    {items.map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate">{names.get(i.partTypeId) ?? i.description}{i.partBrand ? ` · ${i.partBrand}` : ''}</span>
                        <span className="shrink-0 font-mono font-bold">{php(i.cost)}</span>
                      </div>
                    ))}
                    {e.laborCost > 0 && (
                      <div className="flex items-center justify-between gap-2"><span className="text-muted">Labor</span><span className="font-mono font-bold">{php(e.laborCost)}</span></div>
                    )}
                  </div>
                  {(photos > 0 || e.notes) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {photos > 0 && (
                        <span className="flex items-center gap-1 rounded-lg border border-border bg-surface-high px-2.5 py-1.5 font-mono text-[11px]">
                          <Icon name="receipt" className="size-4 text-primary" />{photos} {photos === 1 ? 'photo' : 'photos'}
                        </span>
                      )}
                      {e.notes && <span className="min-w-0 flex-1 truncate text-xs text-muted">{e.notes}</span>}
                    </div>
                  )}
                </Link>
              )
            })}
          </div>
        )
      )}
    </div>
  )
}

function PartCard({ p, vehicle, today, odoKm, dues, open, toggle }: {
  p: PartHistory; vehicle: Vehicle; today: string; odoKm: number | null; dues: RuleDue[]; open: boolean; toggle: () => void
}) {
  const last = p.entries[0]
  const unit = vehicle.unit
  const warranty = warrantyLeft(last, today, odoKm, unit)
  const status = statusOf(dues, warranty, odoKm, unit)
  const since = odoKm != null ? odoKm - last.event.odometerKm : null
  const spec = [last.item.partBrand, last.item.partNumber].filter(Boolean).join(' · ')
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <Link href={`/parts/detail?type=${p.partTypeId}&vehicle=${vehicle.id}`} className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-accent-border bg-accent-bg text-primary"><Icon name={CAT_ICON[p.category]} className="size-[22px]" /></span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-semibold">{p.name}</h2>
              <span className="block truncate font-mono text-xs text-muted">{spec || last.item.description || 'No brand recorded'}</span>
            </div>
          </div>
          {status && <span className={`${badge} ${status.tone}`}>{status.label}</span>}
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-low p-2.5">
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-muted">Last {last.item.partReplaced ? 'installed' : 'serviced'}</span>
            <span className="font-mono text-[15px] font-semibold">{fmtDate(last.event.date)}</span>
            <span className="block text-[11px] font-medium text-warn">{formatDistance(last.event.odometerKm, unit)}</span>
          </div>
          <div className="text-right">
            <span className="block text-[11px] uppercase tracking-wider text-muted">Service span</span>
            <span className="font-mono text-[15px] font-bold">{since != null && since >= 0 ? `${formatDistance(since, unit)} ago` : `${daysBetween(last.event.date, today)} days ago`}</span>
            {warranty && <span className={`block font-mono text-[11px] ${warranty.startsWith('Warranty ended') ? 'text-muted' : 'text-ok'}`}>{warranty}</span>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex min-w-0 items-center gap-1.5"><Icon name="store" className="size-4 shrink-0 text-primary" /><span className="truncate">{last.shopName ?? 'No shop recorded'}</span></span>
          <span className="shrink-0 font-mono text-[15px] font-bold">{php(last.item.cost)}</span>
        </div>
      </Link>
      {p.entries.length > 1 && (
        <>
          <button type="button" onClick={toggle} aria-expanded={open}
            className="flex min-h-tap items-center justify-between border-t border-border pt-2 text-xs font-medium text-primary">
            <span className="flex items-center gap-1"><Icon name="history" className="size-4" />{p.entries.length - 1} past {p.entries.length === 2 ? 'replacement' : 'replacements'} logged</span>
            <Icon name="expand_more" className={`size-[18px] text-muted transition ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-low p-3">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted">Replacement timeline</span>
              {p.entries.map((r, i) => (
                <Link key={r.item.id} href={`/service/detail?id=${r.event.id}`}
                  className={`flex min-h-tap items-center justify-between gap-2 rounded px-2 py-1 text-sm ${i ? 'border border-border bg-surface' : ''}`}>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-mono text-[15px]">{fmtDate(r.event.date)} · {formatDistance(r.event.odometerKm, unit)}</span>
                    <span className="truncate text-[11px] text-muted">
                      {[r.item.partBrand, php(r.item.cost), r.shopName].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className={`shrink-0 font-mono text-[11px] ${i ? 'text-muted' : 'rounded bg-ok-bg px-1.5 py-0.5 font-bold text-ok'}`}>{i ? 'Earlier' : 'Current'}</span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Empty({ filtered, reset }: { filtered: boolean; reset: () => void }) {
  return filtered ? (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-8 text-center shadow-sm">
      <span className="flex size-14 items-center justify-center rounded-full bg-surface-high text-muted"><Icon name="search" className="size-7" /></span>
      <h3 className="font-display text-lg font-semibold">No replacement logs found</h3>
      <p className="max-w-xs text-sm text-muted">Nothing matches that part, search or filter for this vehicle.</p>
      <button type="button" onClick={reset} className="min-h-tap rounded-lg bg-primary px-4 font-semibold text-primary-text shadow-sm">Reset Filter &amp; Search</button>
    </div>
  ) : (
    <EmptyState title="No service logged">
      <Link href="/service/new" className="font-semibold text-primary">Log your first visit</Link> to see when each part was last replaced.
    </EmptyState>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><ServiceAndParts /></Suspense>
}
