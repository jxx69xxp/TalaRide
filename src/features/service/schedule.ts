import { ICE_ONLY_PART_TYPES, type Powertrain } from '@/lib/domain/templates'
import { resolveOdometer, toKm, type Unit } from '@/lib/domain/units'
import type { PartType, ServiceRule } from '@/lib/domain/types'
import { isIntIn, MAX_INTERVAL_DISTANCE, MAX_MONTHS } from '@/lib/domain/limits'
import { saveRow, type TalaDb } from '@/lib/local/repo'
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

export const partTypesForRules = (parts: PartType[], powertrain: Powertrain): PartType[] =>
  powertrain === 'ev' ? parts.filter((p) => !ICE_ONLY_PART_TYPES.includes(p.name)) : parts
