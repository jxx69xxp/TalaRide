import { toKm, type Unit } from '@/lib/domain/units'
import { MAX_INTERVAL_DISTANCE } from '@/lib/domain/limits'

export type PrefsForm = { notifyEmail: boolean; leadDays: number | string; leadDistance: number | string; defaultUnit: Unit }

/** Form values (distance in the chosen unit) -> profile patch (km). Converts once, here. */
export const profilePatch = (f: PrefsForm) => {
  const blank = (v: number | string) => typeof v === 'string' && v.trim() === ''
  if (blank(f.leadDays) || blank(f.leadDistance)) throw new Error('Fill in both reminder numbers.')
  const leadDays = Number(f.leadDays)
  const leadDistance = Number(f.leadDistance)
  if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 60) throw new Error('Days ahead must be a whole number from 0 to 60.')
  if (!Number.isFinite(leadDistance) || leadDistance < 0 || leadDistance > MAX_INTERVAL_DISTANCE) throw new Error('Distance ahead must be from 0 to 1,000,000.')
  return { notifyEmail: f.notifyEmail, leadDays, leadDistanceKm: toKm(leadDistance, f.defaultUnit), defaultUnit: f.defaultUnit }
}
