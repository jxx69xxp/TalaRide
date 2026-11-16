'use client'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useUserDb } from '@/components/UserDbProvider'
import { todayIn } from '@/lib/domain/dates'
import type { Profile, Vehicle } from '@/lib/domain/types'
import { DEFAULT_TZ } from './actions'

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
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <select id={id} {...props} className="min-h-tap rounded-card border border-border bg-surface px-3 text-text">{children}</select>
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
