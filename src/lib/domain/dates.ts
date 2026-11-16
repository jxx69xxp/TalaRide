const DAY_MS = 86_400_000

const parse = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const fmt = (d: Date): string => d.toISOString().slice(0, 10)

/** Local calendar date (YYYY-MM-DD) in the given IANA timezone. */
export const todayIn = (tz: string, now: Date = new Date()): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Manila' }).format(now)
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now) // invalid tz in the profile
  }
}

/** Add months, clamping to the end of the target month. */
export const addMonths = (dateISO: string, months: number): string => {
  const d = parse(dateISO)
  const day = d.getUTCDate()
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, last))
  return fmt(target)
}

/** b - a in whole days. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((parse(b).getTime() - parse(a).getTime()) / DAY_MS)

/** ISO 8601 week, e.g. '2026-W46'. */
export const isoWeek = (dateISO: string): string => {
  const d = parse(dateISO)
  const dow = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dow) // Thursday of this week
  const year = d.getUTCFullYear()
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}
