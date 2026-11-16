import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { runReminders, type PushFn, type EmailFn } from '@/lib/reminders/run'
import { adminClient, makeUser } from './helpers'

// 2026-11-16 in Asia/Manila (ISO week 2026-W47)
const now = new Date('2026-11-16T01:00:00Z')
const admin = adminClient()

type Call = { endpoint: string; payload: { title: string; body: string; url: string } }
const fakes = (pushImpl?: () => void) => {
  const pushes: Call[] = []
  const emails: Array<{ to: string; subject: string; text: string }> = []
  const push: PushFn = async (sub, payload) => { pushImpl?.(); pushes.push({ endpoint: sub.endpoint, payload }) }
  const email: EmailFn = async (to, subject, text) => { emails.push({ to, subject, text }) }
  return { pushes, emails, push, email }
}

const seedOwner = async (label: string, notifyEmail: boolean) => {
  const u = await makeUser(admin, label)
  await admin.from('profiles').update({ notify_email: notifyEmail }).eq('id', u.id).throwOnError()
  const { data: prof } = await admin.from('profiles').select('email').eq('id', u.id).single().throwOnError()
  const vehicleId = randomUUID()
  await admin.from('vehicles').insert({ id: vehicleId, owner_id: u.id, nickname: 'Civic', powertrain: 'gas' }).throwOnError()
  const rule = async (name: string, baselineOn: string, extra: Record<string, unknown> = {}) => {
    const id = randomUUID()
    await admin.from('service_rules').insert({
      id, owner_id: u.id, vehicle_id: vehicleId, part_type_id: randomUUID(), name, kind: 'replace',
      interval_months: 6, baseline_on: baselineOn, baseline_odometer_km: 10000, ...extra,
    }).throwOnError()
    return id
  }
  const endpoint = `https://push.example/${randomUUID()}`
  await admin.from('push_subscriptions').insert({ owner_id: u.id, endpoint, p256dh: 'p', auth: 'a' }).throwOnError()
  return { id: u.id, email: prof!.email as string, vehicleId, rule, endpoint }
}

describe('runReminders', () => {
  let o: Awaited<ReturnType<typeof seedOwner>>
  let overdue: string
  let dueSoon: string

  beforeAll(async () => {
    o = await seedOwner('rem', false)
    overdue = await o.rule('Replace engine oil', '2026-01-01') // due 2026-07-01
    dueSoon = await o.rule('Replace air filter', '2026-05-20') // due 2026-11-20
    await o.rule('Replace coolant', '2026-10-01') // ok
    await o.rule('Replace wipers', '2026-01-01', { snoozed_until: '2026-12-31' }) // snoozed
  })

  it('sends one batched push with both lines, records deliveries, and does not repeat the same day', async () => {
    const f = fakes()
    const r = await runReminders(admin, { push: f.push, email: f.email, now })
    const mine = f.pushes.filter((c) => c.endpoint === o.endpoint)
    expect(mine).toHaveLength(1)
    expect(mine[0].payload).toEqual({
      title: 'TalaRide: 2 service(s) need attention',
      body: 'Civic: Replace engine oil — overdue (2026-07-01)\nCivic: Replace air filter — due soon (2026-11-20)',
      url: '/',
    })
    expect(f.emails.filter((e) => e.to === o.email)).toHaveLength(0)
    expect(r.sentPush).toBeGreaterThanOrEqual(1)

    const { data: rows } = await admin.from('reminder_deliveries').select('rule_id,due_key,channel').eq('owner_id', o.id).throwOnError()
    expect(rows!.map((x) => `${x.rule_id === overdue ? 'overdue' : x.rule_id === dueSoon ? 'soon' : '?'}|${x.due_key}|${x.channel}`).sort()).toEqual([
      'overdue|2026-01-01|10000:overdue:2026-W47|push',
      'soon|2026-05-20|10000:due_soon|push',
    ])
    const { data: sub } = await admin.from('push_subscriptions').select('last_success_at').eq('endpoint', o.endpoint).single()
    expect(sub!.last_success_at).not.toBeNull()

    const again = fakes()
    await runReminders(admin, { push: again.push, email: again.email, now })
    expect(again.pushes.filter((c) => c.endpoint === o.endpoint)).toHaveLength(0)
  })

  it('a linked service event ends reminders for that rule', async () => {
    const eventId = randomUUID()
    await admin.from('service_events').insert({ id: eventId, owner_id: o.id, vehicle_id: o.vehicleId, date: '2026-11-15', odometer_km: 20000 }).throwOnError()
    await admin.from('service_items').insert({ id: randomUUID(), owner_id: o.id, event_id: eventId, part_type_id: randomUUID(), rule_id: overdue }).throwOnError()
    const nextWeek = fakes()
    await runReminders(admin, { push: nextWeek.push, email: nextWeek.email, now: new Date('2026-11-23T01:00:00Z') })
    // the overdue rule would repeat in W48, but it is done now; the due-soon rule became overdue
    const mine = nextWeek.pushes.filter((c) => c.endpoint === o.endpoint)
    expect(mine).toHaveLength(1)
    expect(mine[0].payload.body).toBe('Civic: Replace air filter — overdue (2026-11-20)')
  })

  it('410 deletes the subscription and falls back to email in the same run', async () => {
    const p = await seedOwner('rem410', false)
    const r1 = await p.rule('Replace engine oil', '2026-01-01')
    const f = fakes(() => { throw { statusCode: 410 } })
    const r = await runReminders(admin, { push: f.push, email: f.email, now })
    expect(r.prunedSubs).toBeGreaterThanOrEqual(1)
    const { data: subs } = await admin.from('push_subscriptions').select('id').eq('owner_id', p.id)
    expect(subs).toEqual([])
    const mine = f.emails.filter((e) => e.to === p.email)
    expect(mine).toHaveLength(1)
    expect(mine[0].subject).toBe('TalaRide: 1 service(s) need attention')
    expect(mine[0].text).toContain('Civic: Replace engine oil — overdue (2026-07-01)')
    // the fallback email delivered the push lines, so the push claim stands too
    const { data: rows } = await admin.from('reminder_deliveries').select('rule_id,channel').eq('owner_id', p.id).order('channel')
    expect(rows).toEqual([{ rule_id: r1, channel: 'push' }, { rule_id: r1, channel: 'email' }])
  })

  it('403 on every sub (e.g. rotated VAPID key) -> fallback email, both claims kept, same-day rerun silent', async () => {
    const p = await seedOwner('rem403', false)
    const r1 = await p.rule('Replace engine oil', '2026-01-01')
    const f = fakes(() => { throw { statusCode: 403 } })
    await runReminders(admin, { push: f.push, email: f.email, now })
    const mine = f.emails.filter((e) => e.to === p.email)
    expect(mine).toHaveLength(1)
    expect(mine[0].text).toContain('Civic: Replace engine oil — overdue (2026-07-01)')
    const { data: subs } = await admin.from('push_subscriptions').select('id').eq('owner_id', p.id)
    expect(subs).toHaveLength(1)
    const { data: rows } = await admin.from('reminder_deliveries').select('rule_id,channel').eq('owner_id', p.id).order('channel')
    expect(rows).toEqual([{ rule_id: r1, channel: 'push' }, { rule_id: r1, channel: 'email' }])

    const again = fakes(() => { throw { statusCode: 403 } })
    await runReminders(admin, { push: again.push, email: again.email, now })
    expect(again.emails.filter((e) => e.to === p.email)).toHaveLength(0)
  })

  it('fallback email omits a reminder already pushed on an earlier day', async () => {
    const p = await seedOwner('remfb', false)
    const a = await p.rule('Replace engine oil', '2026-01-01') // overdue
    const b = await p.rule('Replace air filter', '2026-05-20') // due soon, pushed earlier
    await admin.from('reminder_deliveries').insert({ owner_id: p.id, rule_id: b, due_key: '2026-05-20|10000:due_soon', channel: 'push' }).throwOnError()
    const f = fakes(() => { throw { statusCode: 410 } })
    await runReminders(admin, { push: f.push, email: f.email, now })
    const mine = f.emails.filter((e) => e.to === p.email)
    expect(mine).toHaveLength(1)
    expect(mine[0].text).toContain('Replace engine oil')
    expect(mine[0].text).not.toContain('Replace air filter')
    const { data: rows } = await admin.from('reminder_deliveries').select('rule_id,channel').eq('owner_id', p.id).eq('channel', 'email')
    expect(rows).toEqual([{ rule_id: a, channel: 'email' }])
  })
})
