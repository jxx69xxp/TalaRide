import { describe, expect, it, vi } from 'vitest'
import type { DueResult } from '@/lib/domain/due'
import { channelsFor, dueKey, planOwner, type PlanEntry } from '@/lib/reminders/plan'
import { sendOwner, type SendDeps } from '@/lib/reminders/send'
import { GET } from '@/app/api/cron/send-reminders/route'

const due = (status: DueResult['status'], lastDoneOn = '2026-05-01', lastDoneOdometerKm: number | null = 10000): DueResult => ({
  status, lastDoneOn, lastDoneOdometerKm, nextDueDate: '2026-11-01', nextDueOdometerKm: 15000, estimatedOdometerKm: null, odometerProjected: false,
})
const rule = (id: string, d: DueResult, extra: Partial<{ name: string; kind: 'replace' | 'inspect' }> = {}) =>
  ({ id, vehicleName: 'Civic', name: 'Replace engine oil', kind: 'replace' as const, unit: 'km' as const, due: d, ...extra })
const both = ['push', 'email'] as const

describe('dueKey', () => {
  it('keys on last done and stage; overdue adds the ISO week', () => {
    expect(dueKey(due('due_soon'), 'due_soon', '2026-W46')).toBe('2026-05-01|10000:due_soon')
    expect(dueKey(due('overdue'), 'overdue', '2026-W46')).toBe('2026-05-01|10000:overdue:2026-W46')
    expect(dueKey(due('overdue', '2026-05-01', null), 'overdue', '2026-W47')).toBe('2026-05-01|null:overdue:2026-W47')
  })
})

describe('planOwner', () => {
  it('due_soon, nothing sent -> one entry per channel, stage due_soon', () => {
    const p = planOwner({ week: '2026-W46', rules: [rule('r1', due('due_soon'))], sent: new Set(), channels: [...both] })
    expect(p).toEqual([
      { ruleId: 'r1', dueKey: '2026-05-01|10000:due_soon', channel: 'push', line: 'Civic: Replace engine oil — due soon (2026-11-01 or 15,000 km)' },
      { ruleId: 'r1', dueKey: '2026-05-01|10000:due_soon', channel: 'email', line: 'Civic: Replace engine oil — due soon (2026-11-01 or 15,000 km)' },
    ])
  })
  it('same dueKey already sent on push -> only email planned', () => {
    const p = planOwner({ week: '2026-W46', rules: [rule('r1', due('due_soon'))], sent: new Set(['r1|2026-05-01|10000:due_soon|push']), channels: [...both] })
    expect(p.map((e) => e.channel)).toEqual(['email'])
  })
  it('overdue repeats weekly', () => {
    const sent = new Set(['r1|2026-05-01|10000:overdue:2026-W46|push'])
    const input = { rules: [rule('r1', due('overdue'))], sent, channels: ['push' as const] }
    expect(planOwner({ ...input, week: '2026-W46' })).toEqual([])
    expect(planOwner({ ...input, week: '2026-W47' })).toHaveLength(1)
    expect(planOwner({ ...input, week: '2026-W47' })[0].line).toBe('Civic: Replace engine oil — overdue (2026-11-01 or 15,000 km)')
  })
  it('rename or snooze-then-unsnooze keeps the key; a new linked event changes it', () => {
    const a = planOwner({ week: 'W', rules: [rule('r1', due('due_soon'))], sent: new Set(), channels: ['push'] })[0]
    const b = planOwner({ week: 'W', rules: [rule('r1', due('due_soon'), { name: 'Oil', kind: 'inspect' })], sent: new Set(), channels: ['push'] })[0]
    const c = planOwner({ week: 'W', rules: [rule('r1', due('due_soon', '2026-11-10', 14000))], sent: new Set(), channels: ['push'] })[0]
    expect(b.dueKey).toBe(a.dueKey)
    expect(b.line).toBe('Civic: Inspect Oil — due soon (2026-11-01 or 15,000 km)')
    expect(c.dueKey).not.toBe(a.dueKey)
  })
  it('ok / snoozed / needs_setup / inactive -> nothing planned', () => {
    const rules = (['ok', 'snoozed', 'needs_setup', 'inactive'] as const).map((s, i) => rule(`r${i}`, due(s)))
    expect(planOwner({ week: 'W', rules, sent: new Set(), channels: [...both] })).toEqual([])
  })
  it('formats date-only and distance-only in the vehicle unit', () => {
    const d = { ...due('overdue'), nextDueOdometerKm: null }
    const k = { ...due('overdue'), nextDueDate: null, nextDueOdometerKm: 16093 }
    const p = planOwner({ week: 'W', rules: [rule('a', d), { ...rule('b', k), unit: 'mi' }], sent: new Set(), channels: ['push'] })
    expect(p.map((e) => e.line).sort()).toEqual([
      'Civic: Replace engine oil — overdue (10,000 mi)',
      'Civic: Replace engine oil — overdue (2026-11-01)',
    ])
  })
  it('lists overdue lines before due-soon ones', () => {
    const p = planOwner({ week: 'W', rules: [rule('a', due('due_soon'), { name: 'A' }), rule('b', due('overdue'), { name: 'B' })], sent: new Set(), channels: ['push'] })
    expect(p.map((e) => e.ruleId)).toEqual(['b', 'a'])
  })
})

describe('channelsFor', () => {
  it('push when subscribed; email when opted in or no push', () => {
    expect(channelsFor({ notify_email: false }, 0)).toEqual(['email'])
    expect(channelsFor({ notify_email: false }, 2)).toEqual(['push'])
    expect(channelsFor({ notify_email: true }, 1)).toEqual(['push', 'email'])
  })
})

describe('sendOwner', () => {
  const sub = (id: string) => ({ id, endpoint: `https://push.example/${id}`, p256dh: 'k', auth: 'a' })
  const plan = (channels: Array<'push' | 'email'>): PlanEntry[] =>
    planOwner({ week: 'W', rules: [rule('r1', due('overdue')), rule('r2', due('due_soon'), { name: 'tires', kind: 'inspect' })], sent: new Set(), channels })
  const mkDeps = (over: Partial<SendDeps> = {}) => {
    let n = 0
    const deps = {
      push: vi.fn(async () => {}),
      email: vi.fn(async () => {}),
      claim: vi.fn(async (rows: Array<{ ruleId: string; dueKey: string; channel: 'push' | 'email' }>) => rows.map((r) => ({ ...r, id: `c${n++}` }))),
      unclaim: vi.fn(async () => {}),
      deleteSub: vi.fn(async () => {}),
      touchSub: vi.fn(async () => {}),
      ...over,
    }
    return deps
  }
  const owner = { email: 'o@x.test', subs: [sub('s1'), sub('s2')], channels: ['push', 'email'] as Array<'push' | 'email'> }

  it('one batched push per subscription and one email, listing all claimed lines', async () => {
    const deps = mkDeps()
    const r = await sendOwner(deps, owner, plan([...both]))
    expect(deps.push).toHaveBeenCalledTimes(2)
    expect(deps.push).toHaveBeenCalledWith(owner.subs[0], {
      title: 'TalaRide: 2 service(s) need attention',
      body: 'Civic: Replace engine oil — overdue (2026-11-01 or 15,000 km)\nCivic: Inspect tires — due soon (2026-11-01 or 15,000 km)',
      url: '/',
    })
    expect(deps.touchSub).toHaveBeenCalledTimes(2)
    expect(deps.email).toHaveBeenCalledTimes(1)
    expect(vi.mocked(deps.email!).mock.calls[0]).toEqual(expect.arrayContaining(['o@x.test', 'TalaRide: 2 service(s) need attention']))
    expect(r).toEqual({ planned: 4, sentPush: 2, sentEmail: 1, pruned: 0, skipped: 0 })
  })

  it('a sub returning 410 -> deleteSub called, no push delivery kept, email still sent', async () => {
    const deps = mkDeps({ push: vi.fn(async () => { throw { statusCode: 410 } }) })
    const r = await sendOwner(deps, { ...owner, subs: [sub('s1')] }, plan([...both]))
    expect(deps.deleteSub).toHaveBeenCalledWith('s1')
    expect(deps.unclaim).toHaveBeenCalledWith(['c0', 'c1'])
    expect(deps.email).toHaveBeenCalledTimes(1)
    expect(r).toMatchObject({ sentPush: 0, sentEmail: 1, pruned: 1 })
  })

  it('push-only owner whose last sub is gone falls back to email in the same run', async () => {
    const deps = mkDeps({ push: vi.fn(async () => { throw { statusCode: 404 } }) })
    const r = await sendOwner(deps, { ...owner, subs: [sub('s1')], channels: ['push'] }, plan([...both]))
    expect(deps.email).toHaveBeenCalledTimes(1)
    expect(deps.claim).toHaveBeenLastCalledWith([
      expect.objectContaining({ ruleId: 'r1', channel: 'email' }),
      expect.objectContaining({ ruleId: 'r2', channel: 'email' }),
    ])
    expect(r).toMatchObject({ sentPush: 0, sentEmail: 1, pruned: 1 })
  })

  it('a transient push failure keeps no claim and does not fall back while a sub remains', async () => {
    const deps = mkDeps({ push: vi.fn(async () => { throw { statusCode: 500 } }) })
    const r = await sendOwner(deps, { ...owner, channels: ['push'] }, plan([...both]))
    expect(deps.unclaim).toHaveBeenCalledWith(['c0', 'c1'])
    expect(deps.deleteSub).not.toHaveBeenCalled()
    expect(deps.email).not.toHaveBeenCalled()
    expect(r).toMatchObject({ sentPush: 0, sentEmail: 0 })
  })

  it('one sub gone, another works -> push kept', async () => {
    const deps = mkDeps({ push: vi.fn(async (s: { id: string }) => { if (s.id === 's1') throw { statusCode: 410 } }) })
    const r = await sendOwner(deps, { ...owner, channels: ['push'] }, plan([...both]))
    expect(deps.unclaim).not.toHaveBeenCalled()
    expect(deps.email).not.toHaveBeenCalled()
    expect(r).toMatchObject({ sentPush: 1, pruned: 1 })
  })

  it('only claimed lines are sent; nothing claimed -> nothing sent', async () => {
    const deps = mkDeps({ claim: vi.fn(async () => []) })
    const r = await sendOwner(deps, owner, plan([...both]))
    expect(deps.push).not.toHaveBeenCalled()
    expect(deps.email).not.toHaveBeenCalled()
    expect(r).toMatchObject({ sentPush: 0, sentEmail: 0 })
  })

  it('email failure releases its claims', async () => {
    const deps = mkDeps({ email: vi.fn(async () => { throw new Error('resend down') }) })
    const r = await sendOwner(deps, { ...owner, subs: [], channels: ['email'] }, plan([...both]))
    expect(deps.unclaim).toHaveBeenCalledWith(['c0', 'c1'])
    expect(r.sentEmail).toBe(0)
  })

  it('unconfigured channel is skipped, not claimed; push unconfigured falls back to email', async () => {
    const deps = mkDeps({ push: null })
    const r = await sendOwner(deps, { ...owner, channels: ['push'] }, plan([...both]))
    expect(deps.claim).toHaveBeenCalledTimes(1)
    expect(vi.mocked(deps.claim).mock.calls[0][0].every((c: { channel: string }) => c.channel === 'email')).toBe(true)
    expect(r).toMatchObject({ skipped: 1, sentEmail: 1 })
    const deps2 = mkDeps({ email: null })
    const r2 = await sendOwner(deps2, { ...owner, subs: [], channels: ['email'] }, plan([...both]))
    expect(deps2.claim).not.toHaveBeenCalled()
    expect(r2).toMatchObject({ skipped: 1, sentEmail: 0 })
  })
})

describe('GET /api/cron/send-reminders', () => {
  it('without the bearer -> 401', async () => {
    process.env.CRON_SECRET = 'cron-test-secret'
    expect((await GET(new Request('http://x/api/cron/send-reminders'))).status).toBe(401)
    const bad = new Request('http://x/api/cron/send-reminders', { headers: { authorization: 'Bearer nope' } })
    expect((await GET(bad)).status).toBe(401)
  })
  it('401 when CRON_SECRET is unset, even with an empty bearer', async () => {
    delete process.env.CRON_SECRET
    const req = new Request('http://x/api/cron/send-reminders', { headers: { authorization: 'Bearer ' } })
    expect((await GET(req)).status).toBe(401)
  })
})
