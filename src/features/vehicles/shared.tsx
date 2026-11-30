'use client'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useUserDb } from '@/components/UserDbProvider'
import { todayIn } from '@/lib/domain/dates'
import type { BodyType, Profile, Vehicle } from '@/lib/domain/types'
import type { Powertrain } from '@/lib/domain/templates'
import { Icon, type IconName } from '@/components/ui/Icon'
import { DEFAULT_TZ } from './actions'
import { useVehiclePhotoUrl } from './photo'

/** Today in the owner's timezone (profile, falling back to Manila before the profile has synced). */
export const useToday = (): string => {
  const db = useUserDb()
  const tz = useLiveQuery(async () => ((await db.table('profiles').toCollection().first()) as Profile | undefined)?.timezone, [db])
  return todayIn(tz || DEFAULT_TZ)
}

export const useVehicles = (): Vehicle[] | undefined => {
  const db = useUserDb()
  return useLiveQuery(async () => (await db.table('vehicles').toArray() as Vehicle[]).filter((v) => !v.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [db])
}

export type Identity = { nickname: string; brand: string; model: string; year: string }
/** Returns field errors; empty object = valid. */
export const validateIdentity = (f: Identity, nextYear: number): Partial<Record<keyof Identity, string>> => {
  const e: Partial<Record<keyof Identity, string>> = {}
  if (!f.nickname.trim()) e.nickname = 'Required'
  if (!f.brand.trim()) e.brand = 'Required'
  if (!f.model.trim()) e.model = 'Required'
  const y = Number(f.year)
  if (!Number.isInteger(y) || y < 1950 || y > nextYear) e.year = `Enter a year from 1950 to ${nextYear}`
  return e
}

export function Select({ label, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold">{label}</label>
      <select id={id} {...props} className="min-h-12 rounded-xl border border-border-strong bg-surface px-3.5 text-text shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25">{children}</select>
    </div>
  )
}

const LAST = 'talaride:lastVehicle'
/** Vehicle shown on the dashboard: the explicit pick, else the remembered one, else the first by nickname. */
export const useChosenVehicle = (vehicles: Vehicle[] | undefined) => {
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => { try { setPicked(localStorage.getItem(LAST)) } catch {} }, [])
  const sorted = vehicles && [...vehicles].sort((a, b) => a.nickname.localeCompare(b.nickname))
  const vehicle = sorted?.find((v) => v.id === picked) ?? sorted?.[0]
  const choose = (id: string) => { setPicked(id); try { localStorage.setItem(LAST, id) } catch {} }
  return { vehicle, sorted, choose }
}

export const DEFAULT_LEAD = { days: 7, distanceKm: 500 }
/** Lead times and timezone from the profile, with defaults until it has synced. */
export const useProfilePrefs = (): { tz: string; lead: { days: number; distanceKm: number } } => {
  const db = useUserDb()
  const p = useLiveQuery(async () => (await db.table('profiles').toCollection().first()) as Profile | undefined, [db])
  return { tz: p?.timezone || DEFAULT_TZ, lead: p ? { days: p.leadDays ?? 7, distanceKm: p.leadDistanceKm ?? 500 } : DEFAULT_LEAD }
}

export const BODY_TYPES: { value: BodyType; label: string; icon: IconName }[] = [
  { value: 'car', label: 'Car / Sedan', icon: 'car' }, { value: 'suv', label: 'SUV / CUV', icon: 'car' },
  { value: 'pickup', label: 'Pickup', icon: 'truck' }, { value: 'motorcycle', label: 'Motorcycle', icon: 'motorcycle' },
]
export const POWERTRAINS: { value: Powertrain; label: string }[] = [
  { value: 'gas', label: 'Gasoline' }, { value: 'diesel', label: 'Diesel' }, { value: 'hybrid', label: 'Hybrid' },
  { value: 'phev', label: 'Plug-in' }, { value: 'ev', label: '100% EV' },
]
export const bodyOf = (v: Pick<Vehicle, 'bodyType'>): BodyType => v.bodyType ?? 'car'
export const bodyLabel = (v: Pick<Vehicle, 'bodyType'>) => BODY_TYPES.find((b) => b.value === bodyOf(v))!.label
export const vehicleIcon = (v: Pick<Vehicle, 'bodyType'>): IconName => BODY_TYPES.find((b) => b.value === bodyOf(v))!.icon
export const powertrainLabel = (p: Powertrain) => POWERTRAINS.find((x) => x.value === p)?.label ?? p

/** Single-choice chip row (radio group) used by the vehicle forms. */
export function Chips<T extends string>({ label, value, options, onChange, cols = 4 }: {
  label: string; value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; cols?: number
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-muted">{label}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const on = o.value === value
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
              className={`flex min-h-tap flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2 text-xs font-semibold transition ${
                on ? 'bg-accent-bg text-primary ring-2 ring-accent' : 'bg-surface-high text-muted'}`}>
              {o.icon && <Icon name={o.icon} className="size-5" />}
              {o.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Vehicle photo, or its body-type icon when there is none (or it is remote and the phone is offline). */
export function VehicleThumb({ vehicle, className = 'size-12', iconClass = 'size-7' }: { vehicle: Vehicle; className?: string; iconClass?: string }) {
  const db = useUserDb()
  const url = useVehiclePhotoUrl(db, vehicle.id)
  return url
    ? <img src={url} alt={`Photo of ${vehicle.nickname}`} className={`shrink-0 rounded-xl object-cover ${className}`} />
    : <span className={`flex shrink-0 items-center justify-center rounded-xl border border-accent-border bg-accent-bg text-primary ${className}`}><Icon name={vehicleIcon(vehicle)} className={iconClass} /></span>
}
