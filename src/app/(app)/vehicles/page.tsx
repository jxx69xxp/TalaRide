'use client'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Icon } from '@/components/ui/Icon'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { todayIn } from '@/lib/domain/dates'
import { ruleLabel } from '@/lib/domain/due'
import { formatDistance } from '@/lib/domain/units'
import type { Vehicle } from '@/lib/domain/types'
import { vehicleSummaries } from '@/features/vehicles/garage'
import { removeVehiclePhoto, setVehiclePhoto, useVehiclePhotoUrl } from '@/features/vehicles/photo'
import { bodyLabel, bodyOf, powertrainLabel, useChosenVehicle, useProfilePrefs, useVehicles, vehicleIcon } from '@/features/vehicles/shared'

type Filter = 'all' | 'car' | 'moto'
type Summary = Awaited<ReturnType<typeof vehicleSummaries>> extends Map<string, infer S> ? S : never

const label = 'font-mono text-[10px] font-bold uppercase tracking-wider text-muted'

function Photo({ vehicle }: { vehicle: Vehicle }) {
  const db = useUserDb()
  const user = useUser()
  const url = useVehiclePhotoUrl(db, vehicle.id)
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const pick = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    try { await setVehiclePhoto(db, user.id, vehicle.id, file) } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="relative min-h-[78px] overflow-hidden rounded-xl bg-surface-high">
      {url
        ? <img src={url} alt={`Photo of ${vehicle.nickname}`} className="absolute inset-0 size-full object-cover" />
        : <span className="absolute inset-0 flex items-center justify-center text-muted"><Icon name={vehicleIcon(vehicle)} className="size-8" /></span>}
      <button type="button" onClick={() => input.current?.click()} aria-label={url ? `Change photo of ${vehicle.nickname}` : `Add photo of ${vehicle.nickname}`}
        className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-inverse/60 to-transparent pb-1 font-mono text-[10px] font-bold text-inverse-text opacity-90">
        <span className="flex items-center gap-1"><Icon name="camera" className="size-3.5" />{url ? 'Change' : 'Add photo'}</span>
      </button>
      {url && (
        <button type="button" onClick={() => { if (window.confirm('Remove this photo?')) void removeVehiclePhoto(db, user.id, vehicle.id) }}
          className="absolute right-0 top-0 flex size-11 items-center justify-center text-inverse-text" aria-label={`Remove photo of ${vehicle.nickname}`}>
          <span className="flex size-6 items-center justify-center rounded bg-inverse/60"><Icon name="close" className="size-3.5" /></span>
        </button>
      )}
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1}
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {error && <p role="alert" className="absolute inset-x-0 bottom-0 bg-danger-bg p-1 text-[10px] text-danger">{error}</p>}
    </div>
  )
}

function VehicleCard({ v, s, active, onActivate }: { v: Vehicle; s: Summary | undefined; active: boolean; onActivate: () => void }) {
  const [menu, setMenu] = useState(false)
  const spec = (k: string, val: React.ReactNode) => (
    <div className="flex flex-col justify-center rounded-xl bg-surface-low p-2.5">
      <span className={label}>{k}</span>
      <span className="font-mono text-sm font-bold">{val}</span>
    </div>
  )
  return (
    <article className={`flex flex-col gap-4 rounded-2xl border bg-surface p-4 ${active ? 'border-accent-border shadow-md' : 'border-border shadow-sm'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-accent-bg text-primary' : 'bg-surface-high text-muted'}`}>
            <Icon name={vehicleIcon(v)} className="size-7" />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-display text-lg font-bold">{v.nickname}</span>
              {bodyOf(v) === 'motorcycle' && <span className="shrink-0 rounded-full bg-surface-high px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-muted">Motorcycle</span>}
            </span>
            <span className="truncate text-xs text-muted">{[v.year, v.brand, v.model, v.variant].filter(Boolean).join(' ')}</span>
          </div>
        </div>
        {active
          ? <span className="flex shrink-0 items-center gap-1 rounded-full border border-ok-border bg-ok-bg px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-ok"><Icon name="check_circle" className="size-3.5" />Active</span>
          : <button type="button" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted"><Icon name="more_vert" label={`More for ${v.nickname}`} className="size-5" /></button>}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <Photo vehicle={v} />
        <div className="col-span-2 grid grid-cols-2 gap-1.5">
          {spec('Plate', v.plate || '—')}
          {spec('Odometer', s?.odometerKm != null ? formatDistance(s.odometerKm, v.unit) : '—')}
          {spec('Fuel', <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-accent" />{powertrainLabel(v.powertrain)}</span>)}
          {spec('Type', bodyLabel(v))}
        </div>
      </div>

      {s && s.overdue.length > 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-danger-bg p-2">
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-danger text-surface"><Icon name="error" className="size-4" /></span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-bold text-danger">{s.overdue.length} service item{s.overdue.length === 1 ? '' : 's'} overdue</span>
              <span className="truncate text-xs text-danger">{s.overdue.map((d) => ruleLabel(d.rule)).join(', ')}</span>
            </span>
          </span>
          <Link href={`/service/new?vehicle=${v.id}&rule=${s.overdue[0].rule.id}`} className="flex min-h-tap shrink-0 items-center rounded-lg bg-surface px-3 text-xs font-bold text-danger shadow-sm">Log PMS</Link>
        </div>
      ) : s?.next ? (
        <div className="flex items-center gap-2 rounded-xl border border-ok-border bg-ok-bg px-2.5 py-2 text-sm text-ok">
          <Icon name="shield" className="size-5" />
          <span className="font-medium">Nothing overdue · Next: {ruleLabel(s.next.rule)}{s.next.due.nextDueDate ? ` by ${s.next.due.nextDueDate}` : ''}</span>
        </div>
      ) : null}

      <div className="flex items-center justify-between border-t border-border pt-2">
        <Link href={`/service?vehicle=${v.id}&view=log`} className="flex min-h-tap items-center gap-1 text-sm font-medium text-muted"><Icon name="history" className="size-5" />Service records</Link>
        {active
          ? <Link href={`/vehicles/edit?id=${v.id}`} className="flex min-h-tap items-center gap-1 rounded-xl bg-surface-high px-4 text-sm font-bold"><Icon name="edit" className="size-4" />Edit</Link>
          : <button type="button" onClick={onActivate} className="flex min-h-tap items-center gap-2 rounded-xl bg-surface-high px-4 text-sm font-bold"><Icon name="swap" className="size-5" />Switch active vehicle</button>}
      </div>

      {menu && !active && (
        <div className="flex flex-col gap-1 rounded-xl bg-surface-low p-2">
          <Link href={`/vehicles/edit?id=${v.id}`} className="flex min-h-tap items-center justify-between rounded px-2 text-sm font-medium">
            <span className="flex items-center gap-2"><Icon name="edit" className="size-5 text-muted" />Edit details &amp; plate</span>
            <Icon name="chevron_right" className="size-4 text-muted" />
          </Link>
        </div>
      )}
    </article>
  )
}

export default function MyGarage() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const { vehicle: active, choose } = useChosenVehicle(vehicles)
  const { tz, lead } = useProfilePrefs()
  const today = todayIn(tz)
  const [filter, setFilter] = useState<Filter>('all')
  const [toast, setToast] = useState<string | null>(null)
  const ids = vehicles?.map((v) => v.id).join(',') ?? ''
  const summaries = useLiveQuery(() => (vehicles ? vehicleSummaries(db, vehicles.map((v) => v.id), today, lead) : undefined), [db, ids, today, lead.days, lead.distanceKm])

  if (!vehicles) return <p className="text-muted">Loading…</p>
  const motos = vehicles.filter((v) => bodyOf(v) === 'motorcycle')
  const cars = vehicles.filter((v) => bodyOf(v) !== 'motorcycle')
  const shown = filter === 'car' ? cars : filter === 'moto' ? motos : vehicles
  // Active vehicle first, then the rest in their usual order.
  const ordered = [...shown].sort((a, b) => Number(b.id === active?.id) - Number(a.id === active?.id))
  const pill = (f: Filter, text: string, icon?: 'car' | 'motorcycle') => (
    <button type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
      className={`flex min-h-tap shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${filter === f ? 'bg-inverse text-inverse-text shadow-sm' : 'bg-surface-high text-muted'}`}>
      {icon && <Icon name={icon} className="size-4" />}{text}
    </button>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight">My Garage</h1>
          <span className="rounded-full bg-surface-high px-2.5 py-1 font-mono text-xs font-semibold text-muted">{vehicles.length} vehicle{vehicles.length === 1 ? '' : 's'}</span>
        </div>
        <p className="text-sm text-muted">Switch the active vehicle shown on your Garage and Schedule, add photos, or edit details.</p>
      </div>

      {vehicles.length === 0 ? <EmptyState title="No vehicles yet">Add your car or motorcycle to get a starting maintenance schedule.</EmptyState> : (
        <>
          {motos.length > 0 && cars.length > 0 && (
            <div className="flex gap-2 overflow-x-auto py-0.5">
              {pill('all', `All (${vehicles.length})`)}
              {pill('car', `Cars & Trucks (${cars.length})`, 'car')}
              {pill('moto', `Motorcycles (${motos.length})`, 'motorcycle')}
            </div>
          )}
          {ordered.map((v) => (
            <VehicleCard key={v.id} v={v} s={summaries?.get(v.id)} active={v.id === active?.id}
              onActivate={() => { choose(v.id); setToast(`Switched active vehicle to ${v.nickname}`); setTimeout(() => setToast(null), 2800) }} />
          ))}
        </>
      )}

      <div className="pt-2">
        <Link href="/vehicles/new" className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-display text-lg font-bold text-primary-text shadow-md active:scale-[0.99]">
          <Icon name="add_circle" className="size-6" /> Add New Vehicle or Motorcycle
        </Link>
        <p className="mt-3 flex items-center justify-center gap-2 text-center text-sm text-muted"><Icon name="storage" className="size-4" />Works offline. New vehicles are saved on this phone until the next sync.</p>
        {vehicles.length > 0 && <Link href="/mileage" className="mt-1 flex min-h-tap items-center justify-center text-sm font-semibold text-primary">Log or correct mileage</Link>}
      </div>

      {toast && (
        <div role="status" className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-inverse px-4 py-2.5 text-sm font-semibold text-inverse-text shadow-xl">
          <Icon name="check_circle" className="size-5 text-ok" />{toast}
        </div>
      )}
    </div>
  )
}
