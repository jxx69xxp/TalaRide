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

/** Claim each planned line; only the entries this call inserted come back, so only those are sent. */
const claimEntries = async (deps: SendDeps, entries: PlanEntry[]) => {
  if (!entries.length) return { ids: [] as string[], entries: [] as PlanEntry[] }
  const claimed = await deps.claim(entries.map(({ ruleId, dueKey, channel }) => ({ ruleId, dueKey, channel })))
  const keys = new Set(claimed.map((c) => `${c.ruleId}|${c.dueKey}|${c.channel}`))
  return { ids: claimed.map((c) => c.id), entries: entries.filter((e) => keys.has(`${e.ruleId}|${e.dueKey}|${e.channel}`)) }
}

/**
 * One batched push per subscription and one email per owner. `plan` holds entries for both channels; `owner.channels` picks.
 * A channel that fails releases its claims so the next run retries. If push is attempted but no subscription
 * accepts it (any error), the same lines go out by email in this run instead.
 */
export const sendOwner = async (
  deps: SendDeps,
  owner: { email: string; subs: Sub[]; channels: Channel[]; appUrl?: string },
  plan: PlanEntry[],
) => {
  const r = { planned: 0, sentPush: 0, sentEmail: 0, pruned: 0, skipped: 0 }
  const of = (c: Channel) => plan.filter((p) => p.channel === c)
  const canEmail = !!deps.email && !!owner.email
  const wantsEmail = owner.channels.includes('email')

  // Claims released unless the email goes out; returns whether it did.
  const sendEmail = async (entries: PlanEntry[], releaseOnFail: string[]) => {
    const c = await claimEntries(deps, entries).catch(async (e) => { if (releaseOnFail.length) await deps.unclaim(releaseOnFail); throw e })
    if (!c.entries.length) return
    const lines = c.entries.map((e) => e.line)
    const text = [...lines, ...(owner.appUrl ? ['', `Open TalaRide: ${owner.appUrl}`] : [])].join('\n')
    try {
      await deps.email!(owner.email, subjectFor(lines.length), text)
      r.sentEmail++
    } catch (e) {
      console.error('reminders: email failed', code(e))
      await deps.unclaim([...releaseOnFail, ...c.ids])
    }
  }

  if (owner.channels.includes('push')) {
    if (!deps.push) r.skipped++
    else {
      r.planned += of('push').length
      const { ids, entries } = await claimEntries(deps, of('push'))
      if (entries.length) {
        const lines = entries.map((e) => e.line)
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
              r.pruned++
            }
          }
        } catch (e) {
          if (!r.sentPush) await deps.unclaim(ids)
          throw e
        }
        if (!r.sentPush) {
          // No subscription took it. With email already a channel, push retries next run; otherwise email these lines now.
          if (wantsEmail) await deps.unclaim(ids)
          else if (!canEmail) { r.skipped++; await deps.unclaim(ids) }
          else await sendEmail(entries.map((e) => ({ ...e, channel: 'email' as const })), ids)
        }
      }
    }
  }

  // Email when chosen, or instead of push when push isn't configured on the server.
  if (wantsEmail || (owner.channels.includes('push') && !deps.push)) {
    if (!canEmail) r.skipped++
    else {
      r.planned += of('email').length
      await sendEmail(of('email'), [])
    }
  }
  return r
}
