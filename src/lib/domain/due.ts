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
