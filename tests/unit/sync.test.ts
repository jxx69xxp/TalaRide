import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, type TalaDb } from '@/lib/local/repo'
import { pushOutbox, ChangeRejected, isRejection, type ApplyFn } from '@/lib/sync/push'
import { pullAll, TableMissing, type FetchSince } from '@/lib/sync/pull'
import { resolveConflict } from '@/lib/sync/conflicts'
import { toCamel, toSnake } from '@/lib/sync/case'

let db: TalaDb
let n = 0
let name = ''
beforeEach(() => {
  name = `s${n++}`
  db = openUserDb(name)
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

const serverRow = (id: string, version: number, extra: object = {}) => ({
  id, owner_id: 'u1', version, last_op_id: `op${version}`, updated_at: `2026-11-15T10:00:0${version}Z`, ...extra,
})

describe('case', () => {
  it('toSnake / toCamel map keys shallowly and round-trip', () => {
    const camel = { id: 'a', ownerId: 'u1', odometerKm: 5, deletedAt: null, meta: { innerKey: 1 } }
    const snake = toSnake(camel)
    expect(snake).toEqual({ id: 'a', owner_id: 'u1', odometer_km: 5, deleted_at: null, meta: { innerKey: 1 } })
    expect(toCamel(snake)).toEqual(camel)
  })
})

describe('isRejection', () => {
  it.each([
    ['23505', true], ['P0001', true],
    ['40001', false], ['57014', false], ['08006', false], ['53300', false], ['42501', false],
    ['PGRST202', false], ['', false], [undefined, false],
  ])('%s -> %s', (code, want) => {
    expect(isRejection(code)).toBe(want)
  })
})

describe('pushOutbox identical conflict', () => {
  it('same content as server: no conflict row, local row takes server version', async () => {
    const v = await saveRow<any>(db, 'part_types', { name: 'Tires' }, 'u1')
    const apply: ApplyFn = async (_t, row: any) => ({ status: 'conflict', server_row: serverRow(row.id, 3, { name: 'Tires', deleted_at: null }) })
    const r = await pushOutbox(db, apply)
    expect(r).toEqual({ pushed: 1, conflicts: 0, failed: 0 })
    expect(await db.conflicts.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
    expect(((await db.table('part_types').get(v.id)) as any).version).toBe(3)
  })
})

describe('pushOutbox', () => {
  it('entry already handled by another run between apply and write: local row not overwritten', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'A' }, 'u1')
    const r = await pushOutbox(db, async () => {
      // the other run applied this entry, stored v1, then a newer local edit landed as v2
      await db.outbox.clear()
      await db.table('vehicles').put({ ...v, version: 2, nickname: 'B' })
      return { status: 'applied', row: serverRow(v.id, 1, { nickname: 'A' }) }
    })
    expect(r.pushed).toBe(0)
    expect(await db.table('vehicles').get(v.id)).toMatchObject({ version: 2, nickname: 'B' })
  })

  it('entry gone before a conflict is parked: no conflict written', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'A' }, 'u1')
    const r = await pushOutbox(db, async () => {
      await db.outbox.clear()
      return { status: 'conflict', server_row: serverRow(v.id, 3) }
    })
    expect(r.conflicts).toBe(0)
    expect(await db.conflicts.count()).toBe(0)
    expect((await db.table('vehicles').get(v.id))._needsAttention).toBeUndefined()
  })

  it('two entries for same id: second sent with baseVersion 1; outbox empty; local version 2', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'A' }, 'u1')
    await saveRow<any>(db, 'vehicles', { id: v.id, nickname: 'B' }, 'u1')
    const calls: number[] = []
    const apply: ApplyFn = async (_t, row: any, base) => {
      calls.push(base)
      return { status: 'applied', row: serverRow(row.id, base + 1, { nickname: row.nickname }) }
    }
    const r = await pushOutbox(db, apply)
    expect(r).toEqual({ pushed: 2, conflicts: 0, failed: 0 })
    expect(calls).toEqual([0, 1])
    expect(await db.outbox.count()).toBe(0)
    const local = await db.table('vehicles').get(v.id)
    expect(local.version).toBe(2)
    expect(local.nickname).toBe('B')
  })

  it('applied while another entry queued: keeps newer local edits, takes server version only', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'A' }, 'u1')
    await saveRow<any>(db, 'vehicles', { id: v.id, nickname: 'B' }, 'u1')
    const apply: ApplyFn = async () => {
      throw new Error('stop after first')
    }
    let first = true
    const applyOnce: ApplyFn = async (t, row: any, base, op) => {
      if (!first) return apply(t, row, base, op)
      first = false
      return { status: 'applied', row: serverRow(row.id, 1, { nickname: 'A' }) }
    }
    await pushOutbox(db, applyOnce)
    const local = await db.table('vehicles').get(v.id)
    expect(local).toMatchObject({ version: 1, nickname: 'B', lastOpId: 'op1' })
    const ob = await db.outbox.toArray()
    expect(ob).toHaveLength(1)
    expect(ob[0].baseVersion).toBe(1)
  })

  it('conflict: 1 conflict, row._needsAttention true, no outbox entries for that id', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'Mine' }, 'u1')
    await saveRow<any>(db, 'vehicles', { id: v.id, nickname: 'Mine2' }, 'u1')
    const apply: ApplyFn = async (_t, row: any) => ({ status: 'conflict', server_row: serverRow(row.id, 3, { nickname: 'Theirs' }) })
    const r = await pushOutbox(db, apply)
    expect(r.conflicts).toBe(1)
    expect((await db.table('vehicles').get(v.id))._needsAttention).toBe(true)
    expect(await db.outbox.where('[table+id]').equals(['vehicles', v.id]).count()).toBe(0)
    const c: any = await db.conflicts.get(['vehicles', v.id])
    expect(c.mine.nickname).toBe('Mine2')
    expect(c.theirs).toMatchObject({ nickname: 'Theirs', version: 3, ownerId: 'u1' })
  })

  it('apply throws on entry 1: attempts 1, lastError set, entry 2 not attempted', async () => {
    await saveRow<any>(db, 'vehicles', { nickname: 'A' }, 'u1')
    await saveRow<any>(db, 'shops', { name: 'S' }, 'u1')
    let calls = 0
    const apply: ApplyFn = async () => {
      calls++
      throw new Error('network down')
    }
    const r = await pushOutbox(db, apply)
    expect(r).toEqual({ pushed: 0, conflicts: 0, failed: 1 })
    expect(calls).toBe(1)
    const ob = await db.outbox.orderBy('seq').toArray()
    expect(ob[0]).toMatchObject({ attempts: 1, lastError: 'network down' })
    expect(ob[1].attempts).toBe(0)
  })

  it('old server rejecting pre_trip_checks ("table not allowed") parks it and later entries still push', async () => {
    const chk = await saveRow<any>(db, 'pre_trip_checks', { vehicleId: 'v1' } as any, 'u1')
    const shop = await saveRow<any>(db, 'shops', { name: 'After' }, 'u1')
    const apply: ApplyFn = async (t, row: any) => {
      if (t === 'pre_trip_checks') throw new ChangeRejected('apply_change: table not allowed', 'P0001')
      return { status: 'applied', row: serverRow(row.id, 1) }
    }
    expect(await pushOutbox(db, apply)).toEqual({ pushed: 1, conflicts: 1, failed: 0 })
    expect(await db.outbox.count()).toBe(0)
    expect(await db.conflicts.get(['pre_trip_checks', chk.id])).toBeTruthy()
    expect((await db.table('shops').get(shop.id)).version).toBe(1)
  })

  it('ChangeRejected: conflict with theirs null and error, flagged, entries removed, keeps draining', async () => {
    const bad = await saveRow<any>(db, 'part_types', { name: 'Dup' }, 'u1')
    await saveRow<any>(db, 'part_types', { id: bad.id, name: 'Dup2' }, 'u1')
    const ok = await saveRow<any>(db, 'shops', { name: 'S' }, 'u1')
    const apply: ApplyFn = async (t, row: any) => {
      if (t === 'part_types') throw new ChangeRejected('duplicate key', '23505')
      return { status: 'applied', row: serverRow(row.id, 1) }
    }
    const r = await pushOutbox(db, apply)
    expect(r).toEqual({ pushed: 1, conflicts: 1, failed: 0 })
    expect(await db.outbox.count()).toBe(0)
    const c: any = await db.conflicts.get(['part_types', bad.id])
    expect(c).toMatchObject({ theirs: null, error: 'duplicate key' })
    expect(c.mine.name).toBe('Dup2')
    expect((await db.table('part_types').get(bad.id))._needsAttention).toBe(true)
    expect((await db.table('shops').get(ok.id)).version).toBe(1)
  })

  it('strips _needsAttention before sending', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'A', _needsAttention: true } as any, 'u1')
    let sent: any
    await pushOutbox(db, async (_t, row: any) => {
      sent = row
      return { status: 'applied', row: serverRow(v.id, 1) }
    })
    expect(sent).not.toHaveProperty('_needsAttention')
  })
})

describe('pullAll', () => {
  const fetcher = (rows: Record<string, any[]>, seen: (string | null)[] = []): FetchSince =>
    async (table, cursor) => {
      if (table === 'vehicles') seen.push(cursor)
      return rows[table] ?? []
    }

  it('pulled row whose id has an outbox entry: local row unchanged', async () => {
    const v = await saveRow<any>(db, 'vehicles', { nickname: 'Local' }, 'u1')
    await pullAll(db, fetcher({ vehicles: [serverRow(v.id, 5, { nickname: 'Server' })] }))
    const local = await db.table('vehicles').get(v.id)
    expect(local.nickname).toBe('Local')
    expect(local.version).toBe(0)
  })

  it('a table missing on the server is skipped (cursor kept); other tables still pull', async () => {
    await db.meta.put({ k: 'cursor:pre_trip_checks', v: 'c0' })
    const fetch: FetchSince = async (table) => {
      if (table === 'pre_trip_checks') throw new TableMissing('no table')
      return table === 'vehicles' ? [serverRow('v1', 1, { nickname: 'V' })] : []
    }
    expect(await pullAll(db, fetch)).toBe(1)
    expect((await db.meta.get('cursor:pre_trip_checks'))?.v).toBe('c0')
    await expect(pullAll(db, async () => { throw new Error('boom') })).rejects.toThrow('boom')
  })

  it('pulled tombstone: local deletedAt set', async () => {
    await db.table('vehicles').put({ id: 'v1', version: 1, nickname: 'X', deletedAt: null })
    const n = await pullAll(db, fetcher({ vehicles: [serverRow('v1', 2, { nickname: 'X', deleted_at: '2026-11-15T11:00:00Z' })] }))
    expect(n).toBe(1)
    expect((await db.table('vehicles').get('v1')).deletedAt).toBe('2026-11-15T11:00:00Z')
  })

  it('cursor advances to max updated_at and is passed on the next pull', async () => {
    const seen: (string | null)[] = []
    const rows = { vehicles: [serverRow('a', 3), serverRow('b', 1), serverRow('c', 2)] }
    await pullAll(db, fetcher(rows, seen))
    await pullAll(db, fetcher(rows, seen))
    expect(seen).toEqual([null, '2026-11-15T10:00:03Z'])
  })

  it('dedupes: row already held at same or newer version is not rewritten', async () => {
    await db.table('vehicles').put({ id: 'a', version: 3, nickname: 'Kept', updatedAt: 'x' })
    const n = await pullAll(db, fetcher({ vehicles: [serverRow('a', 3, { nickname: 'Same' })] }))
    expect(n).toBe(0)
    expect((await db.table('vehicles').get('a')).nickname).toBe('Kept')
  })

  it('row in conflict: local mine kept, conflict.theirs refreshed', async () => {
    await db.table('vehicles').put({ id: 'a', version: 1, nickname: 'Mine', _needsAttention: true })
    await db.conflicts.put({ table: 'vehicles', id: 'a', mine: { id: 'a', nickname: 'Mine' }, theirs: { id: 'a', version: 2 } })
    await pullAll(db, fetcher({ vehicles: [serverRow('a', 4, { nickname: 'Newer' })] }))
    expect((await db.table('vehicles').get('a')).nickname).toBe('Mine')
    expect(((await db.conflicts.get(['vehicles', 'a'])) as any).theirs).toMatchObject({ version: 4, nickname: 'Newer' })
  })
})

describe('resolveConflict', () => {
  const seedConflict = async (theirs: any) => {
    await db.table('vehicles').put({ id: 'a', version: 1, nickname: 'Mine', _needsAttention: true })
    await db.conflicts.put({ table: 'vehicles', id: 'a', mine: { id: 'a', version: 1, nickname: 'Mine' }, theirs })
  }

  it("'mine': outbox entry with baseVersion = theirs.version", async () => {
    await seedConflict({ id: 'a', version: 7, nickname: 'Theirs' })
    await resolveConflict(db, 'vehicles', 'a', 'mine', 'u1')
    const ob = await db.outbox.toArray()
    expect(ob).toHaveLength(1)
    expect(ob[0]).toMatchObject({ table: 'vehicles', id: 'a', baseVersion: 7, attempts: 0 })
    expect((ob[0].payload as any).nickname).toBe('Mine')
    const local = await db.table('vehicles').get('a')
    expect(local.nickname).toBe('Mine')
    expect(local._needsAttention).toBeUndefined()
    expect(await db.conflicts.count()).toBe(0)
  })

  it("'theirs': local row equals theirs; conflict removed", async () => {
    const theirs = { id: 'a', version: 7, nickname: 'Theirs', ownerId: 'u1' }
    await seedConflict(theirs)
    await resolveConflict(db, 'vehicles', 'a', 'theirs', 'u1')
    expect(await db.table('vehicles').get('a')).toEqual(theirs)
    expect(await db.conflicts.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  it("'theirs' when theirs is null (rejected change): local row removed", async () => {
    await seedConflict(null)
    await db.meta.put({ k: 'cursor:vehicles', v: '2026-11-15T10:00:09Z' })
    await db.meta.put({ k: 'cursor:shops', v: '2026-11-15T10:00:09Z' })
    await resolveConflict(db, 'vehicles', 'a', 'theirs', 'u1')
    expect(await db.table('vehicles').get('a')).toBeUndefined()
    expect(await db.conflicts.count()).toBe(0)
    expect(await db.meta.get('cursor:vehicles')).toBeUndefined()
    expect(await db.meta.get('cursor:shops')).toBeDefined()
    const seen: (string | null)[] = []
    await pullAll(db, async (t, cursor) => {
      if (t !== 'vehicles') return []
      seen.push(cursor)
      return [serverRow('a', 5, { nickname: 'Server' })]
    })
    expect(seen).toEqual([null])
    expect(await db.table('vehicles').get('a')).toMatchObject({ version: 5, nickname: 'Server' })
  })
})
