import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, softDelete, linkedEventsFor, readingsFor, type TalaDb } from '@/lib/local/repo'

let db: TalaDb
let n = 0
let name = ''
beforeEach(() => {
  name = `u${n++}`
  db = openUserDb(name)
})
afterEach(async () => {
  vi.restoreAllMocks()
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('saveRow', () => {
  it('new row: id assigned, version 0, one outbox entry baseVersion 0 with uuid opId', async () => {
    const row = await saveRow<any>(db, 'vehicles', { nickname: 'Civic' }, 'u1')
    expect(row.id).toMatch(UUID)
    expect(row.version).toBe(0)
    expect(row.ownerId).toBe('u1')
    const ob = await db.outbox.toArray()
    expect(ob).toHaveLength(1)
    expect(ob[0].baseVersion).toBe(0)
    expect(ob[0].opId).toMatch(UUID)
    expect(ob[0].table).toBe('vehicles')
    expect(ob[0].payload).toMatchObject({ id: row.id, nickname: 'Civic' })
  })

  it('twice on same id before sync: 2 outbox entries, both baseVersion 0, merged', async () => {
    const a = await saveRow<any>(db, 'vehicles', { nickname: 'A', brand: 'Honda' }, 'u1')
    const b = await saveRow<any>(db, 'vehicles', { id: a.id, nickname: 'B' }, 'u1')
    expect(b.brand).toBe('Honda')
    const ob = await db.outbox.toArray()
    expect(ob).toHaveLength(2)
    expect(ob.map((o) => o.baseVersion)).toEqual([0, 0])
    expect(ob[1].payload).toMatchObject({ nickname: 'B', brand: 'Honda' })
  })

  it('outbox put throws: row not written', async () => {
    vi.spyOn(db.outbox, 'add').mockRejectedValue(new Error('boom'))
    await expect(saveRow<any>(db, 'vehicles', { id: 'v1', nickname: 'X' }, 'u1')).rejects.toThrow('boom')
    expect(await db.table('vehicles').get('v1')).toBeUndefined()
  })
})

describe('softDelete', () => {
  it('sets deletedAt and outbox payload includes it', async () => {
    const r = await saveRow<any>(db, 'shops', { name: 'S' }, 'u1')
    await softDelete(db, 'shops', r.id)
    const row = await db.table('shops').get(r.id)
    expect(row.deletedAt).toBeTruthy()
    const ob = await db.outbox.toArray()
    expect(ob).toHaveLength(2)
    expect((ob[1].payload as any).deletedAt).toBe(row.deletedAt)
  })
})

describe('queries', () => {
  it('linkedEventsFor: one per event with item for rule; deleted = event or item deleted', async () => {
    const e = (id: string, date: string, extra = {}) =>
      saveRow<any>(db, 'service_events', { id, vehicleId: 'v', date, odometerKm: 100, ...extra }, 'u1')
    const i = (id: string, eventId: string, ruleId: string | null, extra = {}) =>
      saveRow<any>(db, 'service_items', { id, eventId, ruleId, ...extra }, 'u1')
    await e('e1', '2026-01-01')
    await e('e2', '2026-02-01', { deletedAt: 'x' })
    await e('e3', '2026-03-01')
    await e('e4', '2026-04-01')
    await i('i1', 'e1', 'r1')
    await i('i1b', 'e1', 'r1') // same event twice -> one entry
    await i('i2', 'e2', 'r1')
    await i('i3', 'e3', 'r1', { deletedAt: 'x' })
    await i('i4', 'e4', 'r2')
    const out = await linkedEventsFor(db, 'r1')
    expect(out).toHaveLength(3)
    const by = Object.fromEntries(out.map((o) => [o.date, o]))
    expect(by['2026-01-01']).toEqual({ date: '2026-01-01', odometerKm: 100, deleted: false })
    expect(by['2026-02-01'].deleted).toBe(true)
    expect(by['2026-03-01'].deleted).toBe(true)
  })

  it('readingsFor: mapped Reading[] with flaggedLower and deleted', async () => {
    const r = (id: string, vehicleId: string, extra = {}) =>
      saveRow<any>(db, 'odometer_readings', { id, vehicleId, readOn: '2026-01-01', valueKm: 5, flaggedLower: false, ...extra }, 'u1')
    await r('a', 'v1')
    await r('b', 'v1', { flaggedLower: true, deletedAt: 'x' })
    await r('c', 'v2')
    const out = await readingsFor(db, 'v1')
    expect(out).toHaveLength(2)
    expect(out).toContainEqual({ readOn: '2026-01-01', valueKm: 5, flaggedLower: false, deleted: false })
    expect(out).toContainEqual({ readOn: '2026-01-01', valueKm: 5, flaggedLower: true, deleted: true })
  })
})
