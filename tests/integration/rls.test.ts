import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'

// Local Supabase only. Reads URL/keys from env (SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY) or falls back to `npx supabase status -o env`.
function localEnv(): Record<string, string> {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return process.env as Record<string, string>
  }
  const out = execSync('npx supabase status -o env', { encoding: 'utf8' })
  const env: Record<string, string> = {}
  for (const line of out.split('\n')) {
    const m = line.match(/^([A-Z_]+)="?(.*?)"?$/)
    if (m) env[m[1]] = m[2]
  }
  return { SUPABASE_URL: env.API_URL, SUPABASE_ANON_KEY: env.ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: env.SERVICE_ROLE_KEY }
}

const env = localEnv()
const opts = { auth: { persistSession: false, autoRefreshToken: false } }

async function makeUser(admin: SupabaseClient, label: string) {
  const email = `${label}-${randomUUID()}@test.local`
  const password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts)
  const { error: e2 } = await client.auth.signInWithPassword({ email, password })
  if (e2) throw e2
  return { id: data.user.id, client }
}

describe('schema RLS and storage', () => {
  let A: Awaited<ReturnType<typeof makeUser>>
  let B: Awaited<ReturnType<typeof makeUser>>
  const vehicleId = randomUUID()

  beforeAll(async () => {
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts)
    A = await makeUser(admin, 'a')
    B = await makeUser(admin, 'b')
  })

  it('A inserts a vehicle; B cannot see or update it', async () => {
    const ins = await A.client.from('vehicles').insert({
      id: vehicleId, owner_id: A.id, nickname: 'Car', brand: 'Toyota', model: 'Vios', powertrain: 'gas',
    })
    expect(ins.error).toBeNull()

    const sel = await B.client.from('vehicles').select('*')
    expect(sel.error).toBeNull()
    expect(sel.data).toEqual([])

    const upd = await B.client.from('vehicles').update({ nickname: 'Hacked' }).eq('id', vehicleId).select()
    expect(upd.error).toBeNull()
    expect(upd.data).toEqual([])

    const own = await A.client.from('vehicles').select('nickname, version, updated_at').eq('id', vehicleId).single()
    expect(own.data?.nickname).toBe('Car')
  })

  it('B cannot insert a row owned by A', async () => {
    const r = await B.client.from('vehicles').insert({
      id: randomUUID(), owner_id: A.id, nickname: 'x', brand: 'x', model: 'x', powertrain: 'gas',
    })
    expect(r.error).not.toBeNull()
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
    const a = await A.client.from('part_types').insert({ id: randomUUID(), owner_id: A.id, name: 'Oil Filter' })
    expect(a.error).toBeNull()
    const dup = await A.client.from('part_types').insert({ id: randomUUID(), owner_id: A.id, name: 'oil filter' })
    expect(dup.error).not.toBeNull()
    const other = await B.client.from('part_types').insert({ id: randomUUID(), owner_id: B.id, name: 'oil filter' })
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

  it('push_subscriptions are owner-scoped', async () => {
    const r = await A.client.from('push_subscriptions').insert({
      owner_id: A.id, endpoint: `https://e/${randomUUID()}`, p256dh: 'k', auth: 'a',
    })
    expect(r.error).toBeNull()
    const seen = await B.client.from('push_subscriptions').select('*')
    expect(seen.data).toEqual([])
  })
})
