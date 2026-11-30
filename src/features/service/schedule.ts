import { CAR_ONLY_PART_TYPES, ICE_ONLY_PART_TYPES, MOTO_ONLY_PART_TYPES, type Powertrain } from '@/lib/domain/templates'
import { resolveOdometer, toKm, type Unit } from '@/lib/domain/units'
import type { BodyType, PartType, ServiceEvent, ServiceItem, ServiceRule, Shop } from '@/lib/domain/types'
import { isIntIn, MAX_INTERVAL_DISTANCE, MAX_MONTHS } from '@/lib/domain/limits'
import { saveRow, type TalaDb } from '@/lib/local/repo'
import { stableId } from '@/lib/local/ids'
import type { RuleDue } from './queries'
import { requestSync } from '@/lib/sync/engine'

export { ruleLabel } from '@/lib/domain/due'

export type IntervalErrors = { months?: string; distance?: string }
/** Each is a positive integer (months ≤ 600, distance ≤ 1,000,000) or empty; at least one is required. */
export const parseInterval = (months: string, distance: string):
  { ok: true; months: number | null; distance: number | null } | { ok: false; errors: IntervalErrors } => {
  const errors: IntervalErrors = {}
  const one = (s: string, k: keyof IntervalErrors, max: number) => {
    s = s.trim()
    if (!s) return null
    if (!isIntIn(s, 1, max)) { errors[k] = `Enter a whole number from 1 to ${max.toLocaleString('en-PH')}, or leave empty`; return null }
    return Number(s)
  }
  const m = one(months, 'months', MAX_MONTHS)
  const d = one(distance, 'distance', MAX_INTERVAL_DISTANCE)
  if (!errors.months && !errors.distance && m == null && d == null) errors.months = 'Set months, distance or both'
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, months: m, distance: d }
}

const patch = async (db: TalaDb, ownerId: string, id: string, p: Partial<ServiceRule>) => {
  await saveRow<ServiceRule>(db, 'service_rules', { id, ...p }, ownerId)
  requestSync()
}

export const saveInterval = (db: TalaDb, ownerId: string, ruleId: string, unit: Unit, months: number | null, distance: number | null) =>
  patch(db, ownerId, ruleId, { intervalMonths: months, intervalDistanceKm: distance == null ? null : toKm(distance, unit) })

export const setRuleActive = (db: TalaDb, ownerId: string, ruleId: string, active: boolean) => patch(db, ownerId, ruleId, { active })
export const clearSnooze = (db: TalaDb, ownerId: string, ruleId: string) => patch(db, ownerId, ruleId, { snoozedUntil: null })

export const saveBaseline = (db: TalaDb, ownerId: string, rule: ServiceRule, unit: Unit, on: string, odometer: number) =>
  patch(db, ownerId, rule.id, { baselineOn: on, baselineOdometerKm: resolveOdometer(odometer, unit, rule.baselineOdometerKm ?? null).km })

export const addRule = async (
  db: TalaDb, ownerId: string, vehicleId: string, unit: Unit,
  r: { part: PartType; kind: 'replace' | 'inspect'; months: number | null; distance: number | null },
) => {
  await saveRow<ServiceRule>(db, 'service_rules', {
    vehicleId, partTypeId: r.part.id, name: `${r.kind === 'inspect' ? 'Inspect' : 'Replace'} ${r.part.name.toLowerCase()}`, kind: r.kind,
    intervalMonths: r.months, intervalDistanceKm: r.distance == null ? null : toKm(r.distance, unit),
    baselineOn: null, baselineOdometerKm: null, snoozedUntil: null, active: true,
  }, ownerId)
  requestSync()
}

/** Part types that make sense for this vehicle: no ICE-only parts on EVs, no bike parts on cars, no car parts on bikes. */
export const partTypesForRules = (parts: PartType[], powertrain: Powertrain, bodyType?: BodyType | null): PartType[] => {
  const hide = [
    ...(powertrain === 'ev' ? ICE_ONLY_PART_TYPES : []),
    ...(bodyType === 'motorcycle' ? CAR_ONLY_PART_TYPES : MOTO_ONLY_PART_TYPES),
  ]
  return parts.filter((p) => !hide.includes(p.name))
}

/**
 * A rule with its own title (e.g. "Differential fluid flush"). Reuses a live part type of the same name,
 * else creates one with the same stable id service logging would derive, so devices converge.
 */
export const addCustomRule = async (
  db: TalaDb, ownerId: string, vehicleId: string, unit: Unit,
  r: { title: string; kind: 'replace' | 'inspect'; months: number | null; distance: number | null; baselineOn: string | null; baselineOdometer: number | null },
): Promise<ServiceRule> => {
  const title = r.title.trim()
  if (!title) throw new Error('Give the rule a title')
  const key = title.toLowerCase()
  const live = ((await db.table('part_types').toArray()) as PartType[]).filter((p) => !p.deletedAt)
  const part = live.find((p) => p.name.trim().toLowerCase() === key)
    ?? await saveRow<PartType>(db, 'part_types', { id: await stableId(ownerId, key), name: title, deletedAt: null }, ownerId)
  const rule = await saveRow<ServiceRule>(db, 'service_rules', {
    vehicleId, partTypeId: part.id, name: title, kind: r.kind,
    intervalMonths: r.months, intervalDistanceKm: r.distance == null ? null : toKm(r.distance, unit),
    baselineOn: r.baselineOn, baselineOdometerKm: r.baselineOdometer == null ? null : toKm(r.baselineOdometer, unit),
    snoozedUntil: null, active: true,
  }, ownerId)
  requestSync()
  return rule
}

export type LastLog = { date: string; odometerKm: number; shopName: string | null }
/** Latest live service event per rule, with the shop's name. */
export const lastLogs = async (db: TalaDb, ruleIds: string[]): Promise<Map<string, LastLog>> => {
  const items = ((await db.table('service_items').where('ruleId').anyOf(ruleIds).toArray()) as ServiceItem[]).filter((i) => !i.deletedAt)
  const events = new Map<string, ServiceEvent>()
  for (const ev of (await db.table('service_events').bulkGet([...new Set(items.map((i) => i.eventId))])) as (ServiceEvent | undefined)[]) {
    if (ev && !ev.deletedAt) events.set(ev.id, ev)
  }
  const shops = new Map(((await db.table('shops').toArray()) as Shop[]).map((x) => [x.id, x.name]))
  const out = new Map<string, LastLog>()
  for (const it of items) {
    const ev = events.get(it.eventId)
    if (!ev) continue
    const cur = out.get(it.ruleId!)
    if (cur && (cur.date > ev.date || (cur.date === ev.date && cur.odometerKm >= ev.odometerKm))) continue
    out.set(it.ruleId!, { date: ev.date, odometerKm: ev.odometerKm, shopName: (ev.shopId && shops.get(ev.shopId)) || null })
  }
  return out
}

export type Target = { rule: ServiceRule; prevKm: number; nextKm: number; pct: number | null }
/** The live rule due soonest by distance, with progress from its last service (0-100, null without an odometer). */
export const nextTarget = (dues: RuleDue[], odoKm: number | null): Target | null => {
  let best: Target | null = null
  for (const { rule, due } of dues) {
    if (due.status === 'inactive' || due.status === 'needs_setup') continue
    if (due.nextDueOdometerKm == null || due.lastDoneOdometerKm == null) continue
    if (best && best.nextKm <= due.nextDueOdometerKm) continue
    const span = due.nextDueOdometerKm - due.lastDoneOdometerKm
    const pct = odoKm == null || span <= 0 ? null : Math.min(100, Math.max(0, ((odoKm - due.lastDoneOdometerKm) / span) * 100))
    best = { rule, prevKm: due.lastDoneOdometerKm, nextKm: due.nextDueOdometerKm, pct }
  }
  return best
}
