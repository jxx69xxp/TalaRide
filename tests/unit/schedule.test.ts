import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, type TalaDb } from '@/lib/local/repo'
import { createVehicleWithSchedule } from '@/features/vehicles/actions'
import { addRule, clearSnooze, parseInterval, partTypesForRules, saveBaseline, saveInterval, setRuleActive } from '@/features/service/schedule'
import { snoozeRule } from '@/features/service/queries'
import type { PartType, ServiceRule } from '@/lib/domain/types'
import { DEFAULT_PART_TYPES } from '@/lib/domain/templates'

let db: TalaDb
let n = 0
let name = ''
let vid = ''
const U = 'u1'
const rule = (over: Partial<ServiceRule> = {}) =>
  saveRow<ServiceRule>(db, 'service_rules', { vehicleId: vid, partTypeId: 'pt', name: 'R', kind: 'replace', intervalMonths: 6, intervalDistanceKm: 5000, baselineOn: null, baselineOdometerKm: null, snoozedUntil: null, active: true, ...over }, U)
const get = async (id: string) => (await db.table('service_rules').get(id)) as ServiceRule
const outbox = (id: string) => db.outbox.toArray().then((o) => o.filter((e) => e.table === 'service_rules' && e.id === id).length)

beforeEach(async () => {
  name = `sc${n++}`
  db = openUserDb(name)
  vid = await createVehicleWithSchedule(db, U, {
    nickname: 'Mi', brand: 'Honda', model: 'Civic', year: 2020, powertrain: 'gas', unit: 'mi', startOdometer: 1000, rules: [],
  })
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

describe('parseInterval', () => {
  const bad = (m: string, d: string) => expect(parseInterval(m, d).ok).toBe(false)
  it('accepts positive integers, one or both', () => {
    expect(parseInterval('6', '')).toEqual({ ok: true, months: 6, distance: null })
    expect(parseInterval('', '5000')).toEqual({ ok: true, months: null, distance: 5000 })
    expect(parseInterval('6', '5000')).toEqual({ ok: true, months: 6, distance: 5000 })
  })
  it('rejects empty, 0, negative, decimal and non-numeric', () => {
    bad('', ''); bad('  ', ' ')
    bad('0', ''); bad('', '0')
    bad('-1', ''); bad('', '-5')
    bad('1.5', ''); bad('', '2.5')
    bad('abc', ''); bad('', '5k')
  })
  it('reports which field is wrong', () => {
    expect((parseInterval('0', '10') as any).errors).toHaveProperty('months')
    expect((parseInterval('3', 'x') as any).errors).toHaveProperty('distance')
    expect((parseInterval('', '') as any).errors.months).toMatch(/months, distance/)
  })
})

describe('schedule writes', () => {
  it('saveInterval converts mi to km exactly once', async () => {
    const r = await rule()
    await saveInterval(db, U, r.id, 'mi', 12, 1000)
    expect(await get(r.id)).toMatchObject({ intervalMonths: 12, intervalDistanceKm: 1609 })
    await saveInterval(db, U, r.id, 'mi', null, null)
    expect(await get(r.id)).toMatchObject({ intervalMonths: null, intervalDistanceKm: null })
  })

  it('saveBaseline resolves the odometer in the vehicle unit (unchanged value keeps exact km)', async () => {
    const r = await rule({ baselineOdometerKm: 1700 }) // 1056 mi rounded
    await saveBaseline(db, U, r, 'mi', '2026-01-01', 1056)
    expect(await get(r.id)).toMatchObject({ baselineOn: '2026-01-01', baselineOdometerKm: 1700 })
    await saveBaseline(db, U, await get(r.id), 'mi', '2026-01-02', 100)
    expect((await get(r.id)).baselineOdometerKm).toBe(161)
  })

  it('addRule writes the right partTypeId and vehicleId', async () => {
    const part = { id: 'p-oil', name: 'Engine oil & filter' } as PartType
    await addRule(db, U, vid, 'mi', { part, kind: 'inspect', months: 6, distance: 100 })
    const rules = ((await db.table('service_rules').toArray()) as ServiceRule[])
    expect(rules).toHaveLength(1)
    expect(rules[0]).toMatchObject({ vehicleId: vid, partTypeId: 'p-oil', kind: 'inspect', intervalMonths: 6, intervalDistanceKm: 161, active: true, baselineOn: null })
  })

  it('clearSnooze, setRuleActive and snoozeRule write the field', async () => {
    const r = await rule()
    await snoozeRule(db, U, r.id, '2030-01-01')
    expect((await get(r.id)).snoozedUntil).toBe('2030-01-01')
    await clearSnooze(db, U, r.id)
    expect((await get(r.id)).snoozedUntil).toBeNull()
    await setRuleActive(db, U, r.id, false)
    expect((await get(r.id)).active).toBe(false)
    await setRuleActive(db, U, r.id, true)
    expect((await get(r.id)).active).toBe(true)
  })

  it('null-able date/number columns go to the outbox as null, never empty string', async () => {
    const r = await rule({ snoozedUntil: '2030-01-01', baselineOn: '2026-01-01', baselineOdometerKm: 5 })
    await clearSnooze(db, U, r.id)
    await saveInterval(db, U, r.id, 'km', null, 100)
    const added = await addRule(db, U, vid, 'km', { part: { id: 'x', name: 'X' } as PartType, kind: 'replace', months: 1, distance: null })
    void added
    const sent: any[] = (await db.outbox.toArray()).filter((e) => e.table === 'service_rules').map((e) => e.payload)
    const all = sent.flatMap((p) => ['baselineOn', 'snoozedUntil', 'baselineOdometerKm', 'intervalMonths', 'intervalDistanceKm'].filter((k) => k in p).map((k) => [k, p[k]]))
    expect(all.filter(([, v]) => v === '')).toEqual([])
    expect(sent.at(-1)).toMatchObject({ baselineOn: null, baselineOdometerKm: null, snoozedUntil: null, intervalDistanceKm: null })
    expect(sent.find((p) => p.id === r.id && p.snoozedUntil === null && p.intervalMonths === 6)).toBeTruthy()
  })

  it('every write produces an outbox entry', async () => {
    const r = await rule()
    let c = await outbox(r.id)
    for (const f of [
      () => saveInterval(db, U, r.id, 'km', 1, 1), () => setRuleActive(db, U, r.id, false), () => clearSnooze(db, U, r.id),
      () => saveBaseline(db, U, r, 'km', '2026-01-01', 5), () => snoozeRule(db, U, r.id, '2030-01-01'),
    ]) {
      await f()
      const now = await outbox(r.id)
      expect(now).toBe(c + 1)
      c = now
    }
    await addRule(db, U, vid, 'km', { part: { id: 'x', name: 'X' } as PartType, kind: 'replace', months: 1, distance: null })
    const added = ((await db.table('service_rules').toArray()) as ServiceRule[]).find((x) => x.name === 'Replace x')!
    expect(await outbox(added.id)).toBe(1)
  })
})

describe('partTypesForRules', () => {
  const all = DEFAULT_PART_TYPES.map((name) => ({ id: name, name })) as PartType[]
  it('ev hides ICE-only parts', () => {
    const names = partTypesForRules(all, 'ev').map((p) => p.name)
    for (const n of ['Engine oil & filter', 'Spark plugs', 'Timing belt', 'Fuel filter', 'Air filter', 'Transmission fluid']) expect(names).not.toContain(n)
    expect(names).toContain('Cabin filter')
  })
  it('gas keeps everything', () => {
    expect(partTypesForRules(all, 'gas')).toHaveLength(all.length)
  })
})
