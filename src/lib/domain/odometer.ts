import { daysBetween } from './dates'

export type Reading = { readOn: string; valueKm: number; flaggedLower: boolean; deleted: boolean }

const WINDOW_DAYS = 90
const MIN_SPAN_DAYS = 7

/** Latest usable reading, projected forward by the recent km/day rate when there is enough history. */
export const estimateOdometer = (
  readings: Reading[],
  today: string,
): { valueKm: number | null; projected: boolean } => {
  const usable = readings
    .filter((r) => !r.deleted && !r.flaggedLower)
    .sort((a, b) => a.readOn.localeCompare(b.readOn) || a.valueKm - b.valueKm)
  if (usable.length === 0) return { valueKm: null, projected: false }
  const last = usable[usable.length - 1]
  const recent = usable.filter((r) => daysBetween(r.readOn, today) <= WINDOW_DAYS)
  if (recent.length < 2) return { valueKm: last.valueKm, projected: false }
  const first = recent[0]
  const span = daysBetween(first.readOn, last.readOn)
  if (span < MIN_SPAN_DAYS) return { valueKm: last.valueKm, projected: false }
  const rate = Math.max(0, (last.valueKm - first.valueKm) / span)
  const ahead = Math.max(0, daysBetween(last.readOn, today))
  return { valueKm: Math.round(last.valueKm + rate * ahead), projected: true }
}
