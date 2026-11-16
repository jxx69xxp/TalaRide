import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, type TalaDb } from '@/lib/local/repo'
import { stableId } from '@/lib/local/ids'
import { createVehicleWithSchedule, deleteReading, logMileage, markReadingCorrect } from '@/features/vehicles/actions'
import { deleteServiceEvent, logService, updateServiceEvent, type ServiceInput } from '@/features/service/actions'
import { dashboardData, ruleDues } from '@/features/service/queries'
import type { OdometerReading, ServiceItem, ServiceRule } from '@/lib/domain/types'

let db: TalaDb
let n = 0
let name = ''
let vid = ''
let ruleId = ''
const U = 'u1'
const LEAD = { days: 7, distanceKm: 500 }
const TODAY = '2026-06-01'

const oil = () => stableId(U, 'engine oil & filter')
const air = () => stableId(U, 'air filter')

beforeEach(async () => {
  name = `c${n++}`
  db = openUserDb(name)
  vid = await createVehicleWithSchedule(db, U, {
    nickname: 'Civic', brand: 'Honda', model: 'Civic', year: 2020, powertrain: 'gas', unit: 'km', startOdometer: 1000,
    rules: [], today: '2026-05-01',
  })
  ruleId = (await saveRow<ServiceRule>(db, 'service_rules', {
    vehicleId: vid, partTypeId: await oil(), name: 'Oil', kind: 'replace', intervalMonths: null, intervalDistanceKm: 5000,
    baselineOn: '2026-05-01', baselineOdometerKm: 1000, snoozedUntil: null, active: true,
  }, U)).id
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

const svc = async (date: string, odometer: number, over: Partial<ServiceInput> = {}) =>
  logService(db, U, {
    vehicleId: vid, date, odometer, category: 'maintenance', laborCost: 0,
    items: [{ partTypeId: await oil(), partReplaced: true, cost: 100 }], ...over,
  })
const oilDue = async () => (await ruleDues(db, vid, TODAY, LEAD)).find((d) => d.rule.id === ruleId)!.due
const readings = async () => (await db.table('odometer_readings').toArray()) as OdometerReading[]

describe('deleteServiceEvent', () => {
  it('soft-deletes the event, its items and its service reading in one go, and queues them', async () => {
    const id = await svc('2026-05-10', 3000, { items: [
      { partTypeId: await oil(), partReplaced: true, cost: 1 }, { partTypeId: await air(), partReplaced: true, cost: 1 },
    ] })
    const before = await db.outbox.count()
    await deleteServiceEvent(db, U, id)
    expect(((await db.table('service_events').get(id)) as any).deletedAt).toBeTruthy()
    const items = (await db.table('service_items').where('eventId').equals(id).toArray()) as ServiceItem[]
    expect(items.every((i) => i.deletedAt)).toBe(true)
    const svcReading = (await readings()).find((r) => r.source === 'service')!
    expect(svcReading.deletedAt).toBeTruthy()
    expect((await readings()).find((r) => r.source === 'manual')!.deletedAt).toBeNull()
    expect(await db.outbox.count()).toBe(before + 4)
  })

  it('makes the rule fall back to the previous event, then to the baseline', async () => {
    const first = await svc('2026-05-10', 3000)
    const typo = await svc('2026-05-20', 30000)
    expect((await oilDue()).lastDoneOdometerKm).toBe(30000)
    await deleteServiceEvent(db, U, typo)
    expect((await oilDue()).lastDoneOdometerKm).toBe(3000)
    await deleteServiceEvent(db, U, first)
    const d = await oilDue()
    expect(d.lastDoneOn).toBe('2026-05-01')
    expect(d.lastDoneOdometerKm).toBe(1000)
  })

  it('is atomic: a failure mid-way writes nothing', async () => {
    const id = await svc('2026-05-10', 3000)
    const before = await db.outbox.count()
    const orig = db.outbox.add.bind(db.outbox)
    let calls = 0
    db.outbox.add = ((e: any) => (++calls === 2 ? Promise.reject(new Error('boom')) : orig(e))) as any
    await expect(deleteServiceEvent(db, U, id)).rejects.toThrow('boom')
    db.outbox.add = orig as any
    expect(((await db.table('service_events').get(id)) as any).deletedAt).toBeNull()
    expect(await db.outbox.count()).toBe(before)
  })
})

describe('reading corrections', () => {
  it('deleting the typo reading un-sticks the estimate', async () => {
    await logMileage(db, U, vid, '2026-05-10', 50000, false) // typo for 5000
    const typo = (await readings()).find((r) => r.valueKm === 50000)!
    expect((await dashboardData(db, vid, TODAY, LEAD)).latestReading?.valueKm).toBe(50000)
    expect((await logMileage(db, U, vid, '2026-05-20', 6000, false)).needsConfirm).toBe(true)
    await deleteReading(db, U, typo.id)
    const d = await dashboardData(db, vid, TODAY, LEAD)
    expect(d.latestReading?.valueKm).toBe(1000)
    expect(d.estimate.valueKm).not.toBe(50000)
    expect((await logMileage(db, U, vid, '2026-05-20', 6000, false)).needsConfirm).toBe(false)
  })

  it('later readings flagged against the typo stay flagged until marked correct', async () => {
    await logMileage(db, U, vid, '2026-05-10', 50000, false)
    const typo = (await readings()).find((r) => r.valueKm === 50000)!
    await logMileage(db, U, vid, '2026-05-20', 6000, true)
    const later = (await readings()).find((r) => r.valueKm === 6000)!
    expect(later.flaggedLower).toBe(true)
    await deleteReading(db, U, typo.id)
    expect(((await db.table('odometer_readings').get(later.id)) as OdometerReading).flaggedLower).toBe(true)
    await markReadingCorrect(db, U, later.id)
    expect(((await db.table('odometer_readings').get(later.id)) as OdometerReading).flaggedLower).toBe(false)
    expect((await dashboardData(db, vid, TODAY, LEAD)).latestReading?.valueKm).toBe(6000)
  })
})

describe('updateServiceEvent', () => {
  it('updates event, items (add/remove/change), its reading and rule links atomically', async () => {
    const id = await svc('2026-05-20', 30000, { items: [
      { partTypeId: await oil(), partReplaced: true, cost: 100 }, { partTypeId: await air(), partReplaced: true, cost: 50 },
    ] })
    const [oilItem, airItem] = ((await db.table('service_items').where('eventId').equals(id).toArray()) as ServiceItem[])
      .sort((a, b) => b.cost - a.cost)
    expect(oilItem.ruleId).toBe(ruleId)
    await updateServiceEvent(db, U, id, {
      vehicleId: vid, date: '2026-05-21', odometer: 3000, category: 'repair', laborCost: 10,
      items: [
        { id: oilItem.id, partTypeId: await air(), partReplaced: true, cost: 70 }, // part type changed: unlink
        { partTypeId: await oil(), partReplaced: true, cost: 30 }, // new item: links
      ], // airItem removed
    })
    const ev: any = await db.table('service_events').get(id)
    expect(ev).toMatchObject({ date: '2026-05-21', odometerKm: 3000, category: 'repair', partsCost: 100, total: 110 })
    const items = (await db.table('service_items').where('eventId').equals(id).toArray()) as ServiceItem[]
    expect(items.find((i) => i.id === airItem.id)!.deletedAt).toBeTruthy()
    expect(items.find((i) => i.id === oilItem.id)).toMatchObject({ partTypeId: await air(), ruleId: null, cost: 70, deletedAt: null })
    const added = items.find((i) => i.id !== oilItem.id && i.id !== airItem.id)!
    expect(added).toMatchObject({ partTypeId: await oil(), ruleId, cost: 30 })
    const svcReadings = (await readings()).filter((r) => r.source === 'service' && !r.deletedAt)
    // Not flagged lower against its own old (typo) value.
    expect(svcReadings).toEqual([expect.objectContaining({ readOn: '2026-05-21', valueKm: 3000, flaggedLower: false })])
    expect((await oilDue()).lastDoneOdometerKm).toBe(3000)
  })

  it('rejects an empty item list and an unknown event', async () => {
    const id = await svc('2026-05-20', 3000)
    const base = { vehicleId: vid, date: '2026-05-20', odometer: 3000, category: 'maintenance' as const, laborCost: 0 }
    await expect(updateServiceEvent(db, U, id, { ...base, items: [] })).rejects.toThrow()
    await expect(updateServiceEvent(db, U, 'nope', { ...base, items: [{ partTypeId: await oil(), partReplaced: true, cost: 1 }] })).rejects.toThrow()
  })
})
