import { ruleLabel, type DueResult } from '@/lib/domain/due'
import { formatDistance, type Unit } from '@/lib/domain/units'

export type Channel = 'push' | 'email'
export type Stage = 'due_soon' | 'overdue'
export type PlanEntry = { ruleId: string; dueKey: string; channel: Channel; line: string }

/** Keyed on derived last-done values, so renames, snoozes and interval edits don't restart a cycle. Overdue repeats weekly. */
export const dueKey = (due: DueResult, stage: Stage, week: string): string =>
  `${due.lastDoneOn}|${due.lastDoneOdometerKm}:${stage}${stage === 'overdue' ? `:${week}` : ''}`

export const channelsFor = (profile: { notify_email: boolean }, activePushCount: number): Channel[] => [
  ...(activePushCount > 0 ? ['push' as const] : []),
  ...(profile.notify_email || activePushCount === 0 ? ['email' as const] : []),
]

type PlanRule = { id: string; vehicleName: string; name: string; kind: string; unit: Unit; due: DueResult }

const lineFor = (r: PlanRule) => {
  const when = [r.due.nextDueDate, r.due.nextDueOdometerKm != null && formatDistance(r.due.nextDueOdometerKm, r.unit)]
    .filter(Boolean)
    .join(' or ')
  return `${r.vehicleName}: ${ruleLabel(r)} — ${r.due.status === 'overdue' ? 'overdue' : 'due soon'} (${when})`
}

export const planOwner = (input: {
  week: string
  rules: PlanRule[]
  /** `${ruleId}|${dueKey}|${channel}` already delivered */
  sent: Set<string>
  channels: Channel[]
}): PlanEntry[] =>
  input.rules
    .filter((r) => r.due.status === 'overdue' || r.due.status === 'due_soon')
    // overdue first, then by line text
    .map((r) => ({ r, line: lineFor(r) }))
    .sort((a, b) => Number(a.r.due.status !== 'overdue') - Number(b.r.due.status !== 'overdue') || a.line.localeCompare(b.line))
    .flatMap(({ r, line }) => {
      const key = dueKey(r.due, r.due.status as Stage, input.week)
      return input.channels
        .filter((channel) => !input.sent.has(`${r.id}|${key}|${channel}`))
        .map((channel) => ({ ruleId: r.id, dueKey: key, channel, line }))
    })
