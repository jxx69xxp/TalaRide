import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { adminClient, makeUser } from './helpers'

type U = Awaited<ReturnType<typeof makeUser>>

describe('apply_change', () => {
  let A: U
  let B: U
  const call = (u: U, table: string, row: Record<string, unknown>, base: number, op: string) =>
    u.client.rpc('apply_change', { p_table: table, p_row: row, p_base_version: base, p_op_id: op })

  beforeAll(async () => {
    const admin = adminClient()
    A = await makeUser(admin, 'a')
    B = await makeUser(admin, 'b')
  })

  it('insert, retry, update, stale conflict, soft delete', async () => {
    const id = randomUUID()
    const [op1, op2, op3, op4] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const base = { id, nickname: 'Car', powertrain: 'gas' }

    const r1 = await call(A, 'vehicles', base, 0, op1)
    expect(r1.error).toBeNull()
    expect(r1.data.status).toBe('applied')
    expect(r1.data.row).toMatchObject({ id, owner_id: A.id, version: 1, last_op_id: op1 })

    // retry with same op_id is applied, version unchanged
    const r1b = await call(A, 'vehicles', base, 0, op1)
    expect(r1b.data.status).toBe('applied')
    expect(r1b.data.row.version).toBe(1)

    const r2 = await call(A, 'vehicles', { ...base, nickname: 'Car2', version: 50, owner_id: B.id }, 1, op2)
    expect(r2.data.status).toBe('applied')
    expect(r2.data.row).toMatchObject({ nickname: 'Car2', version: 2, owner_id: A.id, last_op_id: op2 })

    const r3 = await call(A, 'vehicles', { ...base, nickname: 'Stale' }, 1, op3)
    expect(r3.data.status).toBe('conflict')
    expect(r3.data.server_row.version).toBe(2)
    expect(r3.data.server_row.nickname).toBe('Car2')

    const r4 = await call(A, 'vehicles', { ...base, nickname: 'Car2', deleted_at: new Date().toISOString() }, 2, op4)
    expect(r4.data.status).toBe('applied')
    expect(r4.data.row.version).toBe(3)
    expect(r4.data.row.deleted_at).not.toBeNull()
    const sel = await A.client.from('vehicles').select('id, deleted_at').eq('id', id)
    expect(sel.data).toHaveLength(1)
  })

  it('profiles row (version 0) can be updated', async () => {
    const r = await call(A, 'profiles', { id: A.id, timezone: 'UTC' }, 0, randomUUID())
    expect(r.data.status).toBe('applied')
    expect(r.data.row).toMatchObject({ timezone: 'UTC', version: 1 })
  })

  it('rejects non-whitelisted tables', async () => {
    for (const t of ['auth.users', 'push_subscriptions', 'reminder_deliveries']) {
      expect((await call(A, t, { id: randomUUID() }, 0, randomUUID())).error).not.toBeNull()
    }
  })

  it('anon cannot call it', async () => {
    const { createClient } = await import('@supabase/supabase-js')
    const { env, opts } = await import('./helpers')
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts)
    const r = await anon.rpc('apply_change', {
      p_table: 'vehicles', p_row: { id: randomUUID(), powertrain: 'gas' }, p_base_version: 0, p_op_id: randomUUID(),
    })
    expect(r.error).not.toBeNull()
  })

  it('B sending A id errors and leaves A row unchanged', async () => {
    const id = randomUUID()
    expect((await call(A, 'vehicles', { id, nickname: 'Mine', powertrain: 'gas' }, 0, randomUUID())).error).toBeNull()
    for (const base of [0, 1]) {
      const r = await call(B, 'vehicles', { id, nickname: 'Hacked', powertrain: 'gas' }, base, randomUUID())
      expect(r.error).not.toBeNull()
    }
    const own = await A.client.from('vehicles').select('nickname, version, owner_id').eq('id', id).single()
    expect(own.data).toEqual({ nickname: 'Mine', version: 1, owner_id: A.id })
  })

  it('direct writes to synced tables are denied', async () => {
    const id = randomUUID()
    expect((await call(A, 'vehicles', { id, nickname: 'x', powertrain: 'gas' }, 0, randomUUID())).error).toBeNull()
    const upd = await A.client.from('vehicles').update({ version: 99 }).eq('id', id).select()
    expect(upd.error).not.toBeNull()
    const ins = await A.client.from('vehicles').insert({ id: randomUUID(), owner_id: A.id, nickname: 'x', powertrain: 'gas' })
    expect(ins.error).not.toBeNull()
    const own = await A.client.from('vehicles').select('version').eq('id', id).single()
    expect(own.data?.version).toBe(1)
  })

  it('op retried after a later op is still applied, not conflict', async () => {
    const id = randomUUID()
    const [op1, op2, op3] = [randomUUID(), randomUUID(), randomUUID()]
    const row = { id, nickname: 'v1', powertrain: 'gas' }
    expect((await call(A, 'vehicles', row, 0, op1)).data.status).toBe('applied')
    expect((await call(A, 'vehicles', { ...row, nickname: 'v2' }, 1, op2)).data.status).toBe('applied')
    expect((await call(A, 'vehicles', { ...row, nickname: 'v3' }, 2, op3)).data.status).toBe('applied')
    const retry = await call(A, 'vehicles', { ...row, nickname: 'v2' }, 1, op2)
    expect(retry.error).toBeNull()
    expect(retry.data.status).toBe('applied')
    expect(retry.data.row).toMatchObject({ version: 3, nickname: 'v3' })
  })

  it('profiles: no insert path, email server-owned, other fields updatable', async () => {
    const bad = await call(A, 'profiles', { id: randomUUID(), timezone: 'UTC' }, 0, randomUUID())
    expect(bad.error).not.toBeNull()
    const { count } = await adminClient().from('profiles').select('*', { count: 'exact', head: true }).eq('owner_id', A.id)
    expect(count).toBe(1)

    const before = (await A.client.from('profiles').select('email').eq('id', A.id).single()).data!.email
    const cur = (await A.client.from('profiles').select('version').eq('id', A.id).single()).data!.version
    const r = await call(A, 'profiles', { id: A.id, email: 'evil@x.test', lead_days: 3 }, cur, randomUUID())
    expect(r.data.status).toBe('applied')
    expect(r.data.row.email).toBe(before)
    expect(r.data.row.lead_days).toBe(3)
  })

  it('pre_trip_checks and vehicle body_type go through apply_change; other owners cannot read or write them', async () => {
    const vid = randomUUID()
    const v = await call(A, 'vehicles', { id: vid, nickname: 'Bike', powertrain: 'gas', body_type: 'motorcycle' }, 0, randomUUID())
    expect(v.data.row.body_type).toBe('motorcycle')
    const id = randomUUID()
    const row = { id, vehicle_id: vid, checked_on: '2026-11-16', items: { battery: true, oil: false }, notes: 'ok' }
    const r = await call(A, 'pre_trip_checks', row, 0, randomUUID())
    expect(r.error).toBeNull()
    expect(r.data.row).toMatchObject({ owner_id: A.id, version: 1, items: { battery: true, oil: false } })
    // B: not visible, cannot update through apply_change, cannot insert directly
    expect((await B.client.from('pre_trip_checks').select('id').eq('id', id)).data).toEqual([])
    expect((await call(B, 'pre_trip_checks', { ...row, notes: 'x' }, 1, randomUUID())).error).not.toBeNull()
    const direct = await A.client.from('pre_trip_checks').insert({ ...row, id: randomUUID(), owner_id: A.id })
    expect(direct.error).not.toBeNull()
    // items must be an object
    expect((await call(A, 'pre_trip_checks', { ...row, id: randomUUID(), items: [] }, 0, randomUUID())).error).not.toBeNull()
  })
})
