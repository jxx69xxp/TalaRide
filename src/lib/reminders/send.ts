import type { Channel, PlanEntry } from './plan'

export type Sub = { id: string; endpoint: string; p256dh: string; auth: string }
export type PushPayload = { title: string; body: string; url: string }
export type Claim = { ruleId: string; dueKey: string; channel: Channel }
export type SendDeps = {
  push: ((sub: Sub, payload: PushPayload) => Promise<unknown>) | null
  email: ((to: string, subject: string, text: string) => Promise<unknown>) | null
  /** Insert reminder_deliveries rows, ignoring duplicates; returns only the rows this call inserted. */
  claim(rows: Claim[]): Promise<Array<Claim & { id: string }>>
  unclaim(ids: string[]): Promise<void>
  deleteSub(id: string): Promise<void>
  touchSub(id: string): Promise<void>
}

export const subjectFor = (n: number) => `TalaRide: ${n} service(s) need attention`
const gone = (e: unknown) => [404, 410].includes((e as { statusCode?: number })?.statusCode ?? 0)
const code = (e: unknown) => String((e as { statusCode?: number })?.statusCode ?? (e as Error)?.name ?? 'error')

/** Claim each planned line, then send only the claimed ones; a failed channel releases its claims so the next run retries. */
const claimLines = async (deps: SendDeps, entries: PlanEntry[]) => {
  if (!entries.length) return { ids: [], lines: [] }
  const claimed = await deps.claim(entries.map(({ ruleId, dueKey, channel }) => ({ ruleId, dueKey, channel })))
  const keys = new Set(claimed.map((c) => `${c.ruleId}|${c.dueKey}|${c.channel}`))
  return {
    ids: claimed.map((c) => c.id),
    lines: entries.filter((e) => keys.has(`${e.ruleId}|${e.dueKey}|${e.channel}`)).map((e) => e.line),
  }
}

/** One batched push per subscription and one email per owner. `plan` holds entries for both channels; `owner.channels` picks. */
export const sendOwner = async (
  deps: SendDeps,
  owner: { email: string; subs: Sub[]; channels: Channel[]; appUrl?: string },
  plan: PlanEntry[],
) => {
  const r = { planned: 0, sentPush: 0, sentEmail: 0, pruned: 0, skipped: 0 }
  const of = (c: Channel) => plan.filter((p) => p.channel === c)
  let alive = deps.push ? owner.subs.length : 0

  if (owner.channels.includes('push')) {
    if (!deps.push) r.skipped++
    else {
      r.planned += of('push').length
      const { ids, lines } = await claimLines(deps, of('push'))
      if (lines.length) {
        const payload = { title: subjectFor(lines.length), body: lines.join('\n'), url: '/' }
        try {
          for (const sub of owner.subs) {
            try {
              await deps.push(sub, payload)
              r.sentPush++
              await deps.touchSub(sub.id)
            } catch (e) {
              if (!gone(e)) { console.error('reminders: push failed', code(e)); continue }
              await deps.deleteSub(sub.id)
              alive--
              r.pruned++
            }
          }
        } finally {
          if (!r.sentPush) await deps.unclaim(ids)
        }
      }
    }
  }

  // Email when chosen, or as the fallback when no working push subscription is left.
  if (owner.channels.includes('email') || alive === 0) {
    if (!deps.email || !owner.email) r.skipped++
    else {
      r.planned += of('email').length
      const { ids, lines } = await claimLines(deps, of('email'))
      if (lines.length) {
        const text = [...lines, ...(owner.appUrl ? ['', `Open TalaRide: ${owner.appUrl}`] : [])].join('\n')
        try {
          await deps.email(owner.email, subjectFor(lines.length), text)
          r.sentEmail++
        } catch (e) {
          console.error('reminders: email failed', code(e))
          await deps.unclaim(ids)
        }
      }
    }
  }
  return r
}
