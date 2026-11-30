import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, type TalaDb } from '@/lib/local/repo'
import { DEFAULT_PART_TYPES, templateFor } from '@/lib/domain/templates'
import { ensurePartTypes, createVehicleWithSchedule, logMileage } from '@/features/vehicles/actions'

let db: TalaDb
let n = 0
let name = ''
beforeEach(() => {
  name = `v${n++}`
  db = openUserDb(name)
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

const base = { nickname: 'Civic', brand: 'Honda', model: 'Civic', year: 2020, powertrain: 'gas' as const, unit: 'km' as const, startOdometer: 1000 }
const all = (p: Parameters<typeof templateFor>[0]) => templateFor(p).map((r) => ({ ...r, include: true }))

describe('createVehicleWithSchedule', () => {
  it('ev: no oil/spark/timing rules; every rule has partTypeId', async () => {
    const id = await createVehicleWithSchedule(db, 'u1', { ...base, powertrain: 'ev', rules: all('ev') })
    const rules: any[] = await db.table('service_rules').where('vehicleId').equals(id).toArray()
    expect(rules.length).toBeGreaterThan(0)
    expect(rules.some((r) => /oil|spark|timing/i.test(r.name))).toBe(false)
    expect(rules.every((r) => r.partTypeId)).toBe(true)
  })
  it('include=false rules not created; optional timing belt only when included', async () => {
    const rules = all('gas').map((r) => (r.partType === 'Timing belt' ? { ...r, include: false } : r))
    const id = await createVehicleWithSchedule(db, 'u1', { ...base, rules })
    const out: any[] = await db.table('service_rules').where('vehicleId').equals(id).toArray()
    expect(out.some((r) => r.name === 'Replace timing belt')).toBe(false)
    const id2 = await createVehicleWithSchedule(db, 'u1', { ...base, rules: all('gas') })
    const out2: any[] = await db.table('service_rules').where('vehicleId').equals(id2).toArray()
    expect(out2.some((r) => r.name === 'Replace timing belt')).toBe(true)
  })
  it("unit 'mi', startOdometer 1000 -> reading valueKm 1609", async () => {
    const id = await createVehicleWithSchedule(db, 'u1', { ...base, unit: 'mi', rules: [] })
    const r: any[] = await db.table('odometer_readings').where('vehicleId').equals(id).toArray()
    expect(r).toHaveLength(1)
    expect(r[0].valueKm).toBe(1609)
  })
  it("baselineOdometer 500 in 'mi' -> baselineOdometerKm 805", async () => {
    const rules = [{ ...all('gas')[0], baselineOn: '2026-01-01', baselineOdometer: 500 }]
    const id = await createVehicleWithSchedule(db, 'u1', { ...base, unit: 'mi', rules })
    const out: any[] = await db.table('service_rules').where('vehicleId').equals(id).toArray()
    expect(out[0].baselineOdometerKm).toBe(805)
    expect(out[0].baselineOn).toBe('2026-01-01')
  })
})

describe('createVehicleWithSchedule atomicity', () => {
  it('a failing rule write leaves no vehicle, rules, or outbox entries', async () => {
    const bad = { ...all('gas')[1] }
    Object.defineProperty(bad, 'intervalMonths', { get() { throw new Error('boom') } })
    await expect(createVehicleWithSchedule(db, 'u1', { ...base, rules: [all('gas')[0], bad] })).rejects.toThrow('boom')
    for (const t of ['vehicles', 'service_rules', 'odometer_readings', 'part_types']) expect(await db.table(t).count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })
})

describe('logMileage', () => {
  it('lower without confirm -> needsConfirm, nothing written', async () => {
    const id = await createVehicleWithSchedule(db, 'u1', { ...base, rules: [] })
    const before = await db.table('odometer_readings').count()
    expect(await logMileage(db, 'u1', id, '2026-02-01', 500, false)).toEqual({ saved: false, needsConfirm: true })
    expect(await db.table('odometer_readings').count()).toBe(before)
  })
  it('lower with confirm -> saved, flaggedLower', async () => {
    const id = await createVehicleWithSchedule(db, 'u1', { ...base, rules: [] })
    expect(await logMileage(db, 'u1', id, '2026-02-01', 500, true)).toEqual({ saved: true, needsConfirm: false })
    const rows: any[] = await db.table('odometer_readings').toArray()
    expect(rows.find((r) => r.valueKm === 500).flaggedLower).toBe(true)
  })
})

describe('ensurePartTypes', () => {
  it('second call creates 0 rows', async () => {
    const a = await ensurePartTypes(db, 'u1')
    const count = await db.table('part_types').count()
    const b = await ensurePartTypes(db, 'u1')
    expect(await db.table('part_types').count()).toBe(count)
    expect(b).toEqual(a)
  })
  it('default ids are deterministic per owner and name', async () => {
    const a = await ensurePartTypes(db, 'u1')
    await db.table('part_types').clear()
    expect(await ensurePartTypes(db, 'u1')).toEqual(a)
  })
  it('reuses existing names case-insensitively', async () => {
    await db.table('part_types').put({ id: 'x1', name: 'engine OIL & filter', ownerId: 'u1', deletedAt: null })
    const m = await ensurePartTypes(db, 'u1')
    expect(m.get('engine oil & filter')).toBe('x1')
    expect(await db.table('part_types').count()).toBe(DEFAULT_PART_TYPES.length)
  })
})
