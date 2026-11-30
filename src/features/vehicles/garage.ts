import { daysBetween } from '@/lib/domain/dates'
import type { DueResult } from '@/lib/domain/due'
import { estimateOdometer, type Reading } from '@/lib/domain/odometer'
import type { Attachment, OdometerReading, PartType, ServiceRule } from '@/lib/domain/types'
import type { TalaDb } from '@/lib/local/db'
import { historyFor, ruleDues, urgency, type RuleDue } from '@/features/service/queries'

type Lead = { days: number; distanceKm: number }

/** Average km/day over the last 90 days of usable readings (needs 2+ readings at least a week apart), else null. */
export const dailyRate = (readings: Reading[], today: string): number | null => {
  const usable = readings.filter((r) => !r.deleted && !r.flaggedLower && daysBetween(r.readOn, today) <= 90)
    .sort((a, b) => a.readOn.localeCompare(b.readOn) || a.valueKm - b.valueKm)
  if (usable.length < 2) return null
  const first = usable[0], last = usable[usable.length - 1]
  const span = daysBetween(first.readOn, last.readOn)
  if (span < 7) return null
  return Math.max(0, (last.valueKm - first.valueKm) / span)
}

/** How far through its interval a rule is, 0..1 (1 = due or past), from whichever of km/time is further along; null when unknown. */
export const dueProgress = (rule: Pick<ServiceRule, 'intervalMonths' | 'intervalDistanceKm'>, due: DueResult, today: string): number | null => {
  if (due.status === 'overdue') return 1
  const odo = due.estimatedOdometerKm ?? due.lastDoneOdometerKm
  const parts: number[] = []
  if (rule.intervalDistanceKm && due.nextDueOdometerKm != null && odo != null) parts.push(1 - (due.nextDueOdometerKm - odo) / rule.intervalDistanceKm)
  if (rule.intervalMonths && due.nextDueDate) parts.push(1 - daysBetween(today, due.nextDueDate) / (rule.intervalMonths * 30.44))
  return parts.length ? Math.min(1, Math.max(0, Math.max(...parts))) : null
}

export type Activity =
  | { kind: 'service'; key: string; date: string; odometerKm: number; eventId: string; parts: string[]; total: number; receipts: number; shopName: string | null; staged: boolean }
  | { kind: 'reading'; key: string; date: string; odometerKm: number; staged: boolean }

/** Everything the Garage dashboard shows for one vehicle, read from the local DB. */
export const garageData = async (db: TalaDb, vehicleId: string, today: string, lead: Lead) => {
  const dues = await ruleDues(db, vehicleId, today, lead)
  const rows = (await db.table('odometer_readings').where('vehicleId').equals(vehicleId).toArray()) as OdometerReading[]
  const readings: Reading[] = rows.map((r) => ({ readOn: r.readOn, valueKm: r.valueKm, flaggedLower: r.flaggedLower, deleted: !!r.deletedAt }))
  const usable = rows.filter((r) => !r.deletedAt && !r.flaggedLower).sort((a, b) => b.readOn.localeCompare(a.readOn) || b.valueKm - a.valueKm)
  const staged = new Set((await db.outbox.toArray()).map((e) => `${e.table}:${e.id}`))
  const names = new Map(((await db.table('part_types').toArray()) as PartType[]).map((p) => [p.id, p.name]))
  const services = await historyFor(db, { vehicleId, limit: 5 })
  const activity: Activity[] = []
  for (const { event, items, shopName } of services) {
    const ids = [event.id, ...items.map((i) => i.id)]
    const receipts = ((await db.table('attachments').where('parentId').anyOf(ids).toArray()) as Attachment[]).filter((a) => !a.deletedAt).length
    activity.push({
      kind: 'service', key: event.id, date: event.date, odometerKm: event.odometerKm, eventId: event.id, total: event.total, receipts, shopName,
      parts: [...new Set(items.map((i) => names.get(i.partTypeId) ?? 'Part'))], staged: staged.has(`service_events:${event.id}`),
    })
  }
  for (const r of usable.filter((r) => r.source === 'manual').slice(0, 5)) {
    activity.push({ kind: 'reading', key: r.id, date: r.readOn, odometerKm: r.valueKm, staged: staged.has(`odometer_readings:${r.id}`) })
  }
  activity.sort((a, b) => b.date.localeCompare(a.date) || b.odometerKm - a.odometerKm)
  const of = (s: string) => dues.filter((d) => d.due.status === s)
  const u = (d: RuleDue) => urgency(d.due, today, lead)
  return {
    overdue: of('overdue').sort((a, b) => u(b) - u(a)),
    dueSoon: of('due_soon').sort((a, b) => u(a) - u(b)),
    ok: of('ok').sort((a, b) => u(a) - u(b)),
    needsSetup: of('needs_setup'),
    latestReading: usable[0] ?? null,
    estimate: estimateOdometer(readings, today),
    rate: dailyRate(readings, today),
    activity: activity.slice(0, 6),
  }
}

/** Due summary for every vehicle, for the My Garage cards. */
export const vehicleSummaries = async (db: TalaDb, vehicleIds: string[], today: string, lead: Lead) => {
  const out = new Map<string, { overdue: RuleDue[]; next: RuleDue | null; odometerKm: number | null }>()
  for (const id of vehicleIds) {
    const dues = await ruleDues(db, id, today, lead)
    const u = (d: RuleDue) => urgency(d.due, today, lead)
    const live = dues.filter((d) => ['overdue', 'due_soon', 'ok'].includes(d.due.status))
    const rows = ((await db.table('odometer_readings').where('vehicleId').equals(id).toArray()) as OdometerReading[])
      .filter((r) => !r.deletedAt && !r.flaggedLower).sort((a, b) => b.readOn.localeCompare(a.readOn) || b.valueKm - a.valueKm)
    out.set(id, {
      overdue: dues.filter((d) => d.due.status === 'overdue'),
      next: live.filter((d) => d.due.status !== 'overdue').sort((a, b) => u(a) - u(b))[0] ?? null,
      odometerKm: rows[0]?.valueKm ?? null,
    })
  }
  return out
}
