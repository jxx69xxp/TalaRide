import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { adminClient, env, makeUser, opts } from './helpers'

// Direct writes are revoked: B's attempt must be a permission error or touch 0 rows.
const expectNoWrite = (r: { error: { code?: string } | null; data: unknown[] | null }) => {
  if (r.error) expect(r.error.code).toBe('42501')
  else expect(r.data).toEqual([])
}

const uid = () => randomUUID()
// table -> [minimal valid row (owner_id added), column B tries to change]
const TABLES: Record<string, [() => Record<string, unknown>, string]> = {
  profiles: [() => ({}), 'timezone'],
  vehicles: [() => ({ id: uid(), nickname: 'n', powertrain: 'gas' }), 'nickname'],
  odometer_readings: [() => ({ id: uid(), vehicle_id: uid(), read_on: '2026-01-01', value_km: 1 }), 'value_km'],
  part_types: [() => ({ id: uid(), name: `pt-${uid()}` }), 'name'],
  service_rules: [() => ({ id: uid(), vehicle_id: uid(), part_type_id: uid() }), 'name'],
  service_events: [() => ({ id: uid(), vehicle_id: uid(), date: '2026-01-01', odometer_km: 1 }), 'notes'],
  service_items: [() => ({ id: uid(), event_id: uid(), part_type_id: uid() }), 'description'],
  shops: [() => ({ id: uid(), name: 'shop' }), 'name'],
  attachments: [() => ({ id: uid(), parent_type: 'vehicle', parent_id: uid(), storage_path: 'p' }), 'mime'],
  push_subscriptions: [() => ({ endpoint: `https://e/${uid()}`, p256dh: 'k', auth: 'a' }), 'device_label'],
  reminder_deliveries: [() => ({ rule_id: uid(), due_key: 'k', channel: 'push' }), 'due_key'],
}

describe('schema RLS and storage', () => {
  const admin = adminClient()
  let A: Awaited<ReturnType<typeof makeUser>>
  let B: Awaited<ReturnType<typeof makeUser>>
  const vehicleId = randomUUID()

  beforeAll(async () => {
    A = await makeUser(admin, 'a')
    B = await makeUser(admin, 'b')
  })

  it('A inserts a vehicle; B cannot see or update it', async () => {
    const ins = await admin.from('vehicles').insert({
      id: vehicleId, owner_id: A.id, nickname: 'Car', brand: 'Toyota', model: 'Vios', powertrain: 'gas',
    })
    expect(ins.error).toBeNull()

    const sel = await B.client.from('vehicles').select('*')
    expect(sel.error).toBeNull()
    expect(sel.data).toEqual([])

    const upd = await B.client.from('vehicles').update({ nickname: 'Hacked' }).eq('id', vehicleId).select()
    expectNoWrite(upd)

    const own = await A.client.from('vehicles').select('nickname, version, updated_at').eq('id', vehicleId).single()
    expect(own.data?.nickname).toBe('Car')
  })

  it('B cannot insert a row owned by A', async () => {
    const r = await B.client.from('vehicles').insert({
      id: randomUUID(), owner_id: A.id, nickname: 'x', brand: 'x', model: 'x', powertrain: 'gas',
    })
    expect(r.error?.code).toBe('42501')
  })

  it('direct update of version fails', async () => {
    const r = await A.client.from('vehicles').update({ version: 99 }).eq('id', vehicleId).select()
    expect(r.error?.code).toBe('42501')
    const own = await A.client.from('vehicles').select('version').eq('id', vehicleId).single()
    expect(own.data?.version).toBe(0)
  })

  it('profile is created with defaults', async () => {
    const { data, error } = await A.client.from('profiles').select('*').single()
    expect(error).toBeNull()
    expect(data).toMatchObject({
      id: A.id, owner_id: A.id, currency: 'PHP', timezone: 'Asia/Manila', default_unit: 'km',
      notify_email: true, lead_days: 7, lead_distance_km: 500,
    })
  })

  it('part_types name unique per owner, case-insensitive', async () => {
    const a = await admin.from('part_types').insert({ id: randomUUID(), owner_id: A.id, name: 'Oil Filter' })
    expect(a.error).toBeNull()
    const dup = await admin.from('part_types').insert({ id: randomUUID(), owner_id: A.id, name: 'oil filter' })
    expect(dup.error).not.toBeNull()
    const other = await admin.from('part_types').insert({ id: randomUUID(), owner_id: B.id, name: 'oil filter' })
    expect(other.error).toBeNull()
  })

  it('B cannot download A storage object', async () => {
    const path = `${A.id}/x.jpg`
    const up = await A.client.storage.from('attachments').upload(path, new Blob(['hi'], { type: 'image/jpeg' }))
    expect(up.error).toBeNull()
    const own = await A.client.storage.from('attachments').download(path)
    expect(own.error).toBeNull()
    const other = await B.client.storage.from('attachments').download(path)
    expect(other.data).toBeNull()
    expect(other.error).not.toBeNull()
    const bad = await B.client.storage.from('attachments').upload(`${A.id}/y.jpg`, new Blob(['x']))
    expect(bad.error).not.toBeNull()
  })

  it('attachments bucket only takes images up to 10 MB', async () => {
    const up = (name: string, blob: Blob) => A.client.storage.from('attachments').upload(`${A.id}/${name}`, blob)
    expect((await up('ok.png', new Blob(['x'], { type: 'image/png' }))).error).toBeNull()
    expect((await up('a.txt', new Blob(['x'], { type: 'text/plain' }))).error).not.toBeNull()
    expect((await up('big.jpg', new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/jpeg' }))).error).not.toBeNull()
  })

  it('push_subscriptions are owner-scoped', async () => {
    const r = await A.client.from('push_subscriptions').insert({
      owner_id: A.id, endpoint: `https://e/${randomUUID()}`, p256dh: 'k', auth: 'a',
    })
    expect(r.error).toBeNull()
    const seen = await B.client.from('push_subscriptions').select('*')
    expect(seen.data).toEqual([])
  })

  it('part_types name can be recreated after soft delete', async () => {
    const id = randomUUID()
    expect((await admin.from('part_types').insert({ id, owner_id: A.id, name: 'Spark Plug' })).error).toBeNull()
    const del = await admin.from('part_types').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    expect(del.error).toBeNull()
    const again = await admin.from('part_types').insert({ id: randomUUID(), owner_id: A.id, name: 'spark plug' })
    expect(again.error).toBeNull()
  })

  it.each(Object.keys(TABLES))('%s: B cannot see, update or delete A row; A cannot reassign owner', async (table) => {
    const [make, col] = TABLES[table]
    let id: string
    if (table === 'profiles') {
      id = A.id
    } else {
      const row = { ...make(), owner_id: A.id }
      const ins = await admin.from(table).insert(row).select().single()
      expect(ins.error).toBeNull()
      id = (ins.data as { id: string }).id
    }
    const orig = (await A.client.from(table).select('*').eq('id', id).single()).data as Record<string, unknown>
    expect(orig).toBeTruthy()

    const sel = await B.client.from(table).select('*').eq('id', id)
    expect(sel.error).toBeNull()
    expect(sel.data).toEqual([])

    const bad = typeof orig[col] === 'number' ? 999 : 'hacked'
    expectNoWrite(await B.client.from(table).update({ [col]: bad }).eq('id', id).select())
    expectNoWrite(await B.client.from(table).delete().eq('id', id).select())

    const after = (await A.client.from(table).select('*').eq('id', id).single()).data as Record<string, unknown>
    expect(after[col]).toEqual(orig[col])

    const steal = await A.client.from(table).update({ owner_id: B.id }).eq('id', id).select()
    if (table === 'push_subscriptions') expect(steal.error).not.toBeNull() // RLS with-check
    else expectNoWrite(steal)
  })

  it('anon cannot read vehicles', async () => {
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts)
    const r = await anon.from('vehicles').select('*')
    expect(r.error !== null || r.data?.length === 0).toBe(true)
  })
})

describe('push_subscriptions unique (owner_id, endpoint)', () => {
  const admin = adminClient()
  it('two users may share an endpoint; same user twice conflicts; upsert works', async () => {
    const A = await makeUser(admin, 'pa')
    const B = await makeUser(admin, 'pb')
    const endpoint = `https://push.example/${randomUUID()}`
    const row = (id: string) => ({ owner_id: id, endpoint, p256dh: 'k', auth: 'a' })
    expect((await A.client.from('push_subscriptions').insert(row(A.id))).error).toBeNull()
    expect((await B.client.from('push_subscriptions').insert(row(B.id))).error).toBeNull()
    const dup = await A.client.from('push_subscriptions').insert(row(A.id))
    expect(dup.error?.code).toBe('23505')
    const up = await A.client.from('push_subscriptions').upsert({ ...row(A.id), device_label: 'x' }, { onConflict: 'owner_id,endpoint' })
    expect(up.error).toBeNull()
    const got = await A.client.from('push_subscriptions').select('device_label')
    expect(got.data).toEqual([{ device_label: 'x' }])
  })
})
