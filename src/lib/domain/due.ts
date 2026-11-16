import { addMonths, daysBetween } from './dates'
import { estimateOdometer, type Reading } from './odometer'

export type RuleInput = {
  intervalMonths: number | null
  intervalDistanceKm: number | null
  baselineOn: string | null
  baselineOdometerKm: number | null
  snoozedUntil: string | null
  active: boolean
}
export type LinkedEvent = { date: string; odometerKm: number; deleted: boolean }
export type DueStatus = 'overdue' | 'due_soon' | 'ok' | 'snoozed' | 'needs_setup' | 'inactive'
export type DueResult = {
  status: DueStatus
  lastDoneOn: string | null
  lastDoneOdometerKm: number | null
  nextDueDate: string | null
  nextDueOdometerKm: number | null
  estimatedOdometerKm: number | null
  odometerProjected: boolean
}

/** Latest non-deleted linked event, else the rule baseline. */
export const lastDone = (
  rule: RuleInput,
  events: LinkedEvent[],
): { on: string | null; odometerKm: number | null } => {
  const live = events
    .filter((e) => !e.deleted)
    .sort((a, b) => b.date.localeCompare(a.date) || b.odometerKm - a.odometerKm)
  if (live.length) return { on: live[0].date, odometerKm: live[0].odometerKm }
  return { on: rule.baselineOn, odometerKm: rule.baselineOdometerKm }
}

export const computeDue = (
  rule: RuleInput,
  events: LinkedEvent[],
  readings: Reading[],
  today: string,
  lead: { days: number; distanceKm: number },
): DueResult => {
  const done = lastDone(rule, events)
  const est = estimateOdometer(readings, today)
  const nextDueDate =
    done.on && rule.intervalMonths != null ? addMonths(done.on, rule.intervalMonths) : null
  const nextDueOdometerKm =
    done.odometerKm != null && rule.intervalDistanceKm != null
      ? done.odometerKm + rule.intervalDistanceKm
      : null
  const base = {
    lastDoneOn: done.on,
    lastDoneOdometerKm: done.odometerKm,
    nextDueDate,
    nextDueOdometerKm,
    estimatedOdometerKm: est.valueKm,
    odometerProjected: est.projected,
  }
  if (!rule.active) return { ...base, status: 'inactive' }
  if (done.on == null) return { ...base, status: 'needs_setup' }

  const odo = est.valueKm ?? done.odometerKm
  let status: DueStatus = 'ok'
  if (
    (nextDueDate != null && today >= nextDueDate) ||
    (nextDueOdometerKm != null && odo != null && odo >= nextDueOdometerKm)
  ) {
    status = 'overdue'
  } else if (
    (nextDueDate != null && daysBetween(today, nextDueDate) <= lead.days) ||
    (nextDueOdometerKm != null && odo != null && nextDueOdometerKm - odo <= lead.distanceKm)
  ) {
    status = 'due_soon'
  }
  if (status !== 'ok' && rule.snoozedUntil != null && rule.snoozedUntil > today) status = 'snoozed'
  return { ...base, status }
}

/** Inspect rules always read "Inspect …". */
export const ruleLabel = (r: { name: string; kind: string }): string =>
  r.kind === 'inspect' && !/^(inspect|check)\b/i.test(r.name) ? `Inspect ${r.name}` : r.name

/**
 * One LinkedEvent per (rule, event), as the client's linkedEventsFor: deleted when the event is
 * soft-deleted or every item of that event linked to the rule is. Items whose event is missing are skipped.
 */
export const groupLinkedEvents = (
  items: Array<{ eventId: string; ruleId: string | null; deleted: boolean }>,
  events: Array<{ id: string; date: string; odometerKm: number; deleted: boolean }>,
): Map<string, LinkedEvent[]> => {
  const evById = new Map(events.map((e) => [e.id, e]))
  const allItemsDeleted = new Map<string, boolean>() // `${ruleId} ${eventId}` -> every item deleted
  for (const it of items) {
    if (!it.ruleId || !evById.has(it.eventId)) continue
    const k = `${it.ruleId} ${it.eventId}`
    allItemsDeleted.set(k, (allItemsDeleted.get(k) ?? true) && it.deleted)
  }
  const out = new Map<string, LinkedEvent[]>()
  for (const [k, itemsDeleted] of allItemsDeleted) {
    const [ruleId, eventId] = k.split(' ')
    const ev = evById.get(eventId)!
    out.set(ruleId, [...(out.get(ruleId) ?? []), { date: ev.date, odometerKm: ev.odometerKm, deleted: ev.deleted || itemsDeleted }])
  }
  return out
}
