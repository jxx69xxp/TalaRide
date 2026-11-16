import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, softDelete, type TalaDb } from '@/lib/local/repo'
import { createVehicleWithSchedule, logMileage } from '@/features/vehicles/actions'
import { logService } from '@/features/service/actions'
import { dashboardData, snoozeRule } from '@/features/service/queries'
import { stableId } from '@/lib/local/ids'
import type { ServiceRule } from '@/lib/domain/types'

let db: TalaDb
let n = 0
let name = ''
let vid = ''
const U = 'u1'
const LEAD = { days: 7, distanceKm: 500 }
const TODAY = '2026-06-01'

const rule = (over: Partial<ServiceRule>) =>
  saveRow<ServiceRule>(db, 'service_rules', {
    vehicleId: vid, partTypeId: 'pt', name: 'R', kind: 'replace', intervalMonths: 6, intervalDistanceKm: null,
    baselineOn: '2026-05-01', baselineOdometerKm: 1000, snoozedUntil: null, active: true, ...over,
  }, U)

beforeEach(async () => {
  name = `d${n++}`
  db = openUserDb(name)
  vid = await createVehicleWithSchedule(db, U, {
    nickname: 'Civic', brand: 'Honda', model: 'Civic', year: 2020, powertrain: 'gas', unit: 'km', startOdometer: 1000,
    rules: [], today: '2026-05-01',
  })
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

describe('dashboardData', () => {
  it('sorts overdue most-overdue first and dueSoon soonest first', async () => {
    const a = await rule({ name: 'A', baselineOn: '2025-12-01' }) // due 2026-06-01 -> overdue today
    const b = await rule({ name: 'B', baselineOn: '2025-10-01' }) // due 2026-04-01 -> most overdue
    const c = await rule({ name: 'C', baselineOn: '2025-12-08' }) // due 2026-06-08 -> soon
    const d = await rule({ name: 'D', baselineOn: '2025-12-03' }) // due 2026-06-03 -> soonest
    const r = await dashboardData(db, vid, TODAY, LEAD)
    expect(r.overdue.map((x) => x.rule.id)).toEqual([b.id, a.id])
    expect(r.dueSoon.map((x) => x.rule.id)).toEqual([d.id, c.id])
  })

  it('excludes inactive and deleted rules; lists needs_setup separately', async () => {
    await rule({ name: 'inactive', baselineOn: '2025-01-01', active: false })
    const gone = await rule({ name: 'gone', baselineOn: '2025-01-01' })
    await softDelete(db, 'service_rules', gone.id)
    const ns = await rule({ name: 'setup', baselineOn: null, baselineOdometerKm: null })
    const r = await dashboardData(db, vid, TODAY, LEAD)
    expect(r.overdue).toEqual([])
    expect(r.dueSoon).toEqual([])
    expect(r.needsSetup.map((x) => x.rule.id)).toEqual([ns.id])
  })

  it('does not show rules of other vehicles', async () => {
    await rule({ vehicleId: 'other', baselineOn: '2025-01-01' })
    expect((await dashboardData(db, vid, TODAY, LEAD)).overdue).toEqual([])
  })

  it('snoozeRule hides the rule from overdue/dueSoon until that date', async () => {
    const a = await rule({ baselineOn: '2025-01-01' })
    expect((await dashboardData(db, vid, TODAY, LEAD)).overdue).toHaveLength(1)
    await snoozeRule(db, U, a.id, '2026-06-10')
    expect((await dashboardData(db, vid, TODAY, LEAD)).overdue).toHaveLength(0)
    expect((await dashboardData(db, vid, '2026-06-10', LEAD)).overdue).toHaveLength(1)
  })

  it('reads latest reading, estimate and the 5 most recent services from Dexie', async () => {
    await logMileage(db, U, vid, '2026-05-20', 1500, false)
    const pt = await stableId(U, 'air filter')
    for (let i = 1; i <= 6; i++) {
      await logService(db, U, { vehicleId: vid, date: `2026-05-0${i}`, odometer: 1000 + i, category: 'maintenance', laborCost: 0, items: [{ partTypeId: pt, partReplaced: true, cost: 1 }] })
    }
    const r = await dashboardData(db, vid, TODAY, LEAD)
    expect(r.latestReading).toMatchObject({ readOn: '2026-05-20', valueKm: 1500 })
    expect(r.estimate.projected).toBe(true)
    expect(r.estimate.valueKm).toBeGreaterThan(1500)
    expect(r.recent).toHaveLength(5)
    expect(r.recent[0].event.date).toBe('2026-05-06')
  })

  it('a rule whose linked event was soft-deleted falls back to its baseline', async () => {
    const pt = await stableId(U, 'air filter')
    const a = await rule({ partTypeId: pt, baselineOn: '2025-01-01', intervalMonths: 6 })
    const evId = await logService(db, U, { vehicleId: vid, date: '2026-05-30', odometer: 1100, category: 'maintenance', laborCost: 0, items: [{ partTypeId: pt, partReplaced: true, cost: 1 }] })
    expect((await dashboardData(db, vid, TODAY, LEAD)).overdue).toHaveLength(0)
    await softDelete(db, 'service_events', evId)
    const r = await dashboardData(db, vid, TODAY, LEAD)
    expect(r.overdue.map((x) => x.rule.id)).toEqual([a.id])
    expect(r.overdue[0].due.lastDoneOn).toBe('2025-01-01')
  })
})
