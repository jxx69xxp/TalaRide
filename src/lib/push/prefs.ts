import { toKm, type Unit } from '@/lib/domain/units'

export type PrefsForm = { notifyEmail: boolean; leadDays: number; leadDistance: number; defaultUnit: Unit }

/** Form values (distance in the chosen unit) -> profile patch (km). Converts once, here. */
export const profilePatch = (f: PrefsForm) => {
  if (!Number.isInteger(f.leadDays) || f.leadDays < 0 || f.leadDays > 60) throw new Error('Days ahead must be a whole number from 0 to 60.')
  if (!Number.isFinite(f.leadDistance) || f.leadDistance < 0) throw new Error('Distance ahead must be 0 or more.')
  return { notifyEmail: f.notifyEmail, leadDays: f.leadDays, leadDistanceKm: toKm(f.leadDistance, f.defaultUnit), defaultUnit: f.defaultUnit }
}
