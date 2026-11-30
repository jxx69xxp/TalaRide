import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow } from '@/lib/local/repo'
import { stableId } from '@/lib/local/ids'
import { templateFor } from '@/lib/domain/templates'
import { createVehicleWithSchedule } from '@/features/vehicles/actions'
import { migrateLocalData } from '@/lib/local/localMode'

const LOCAL = '11111111-1111-4111-8111-111111111111'
const ACCOUNT = '22222222-2222-4222-8222-222222222222'
const base = { nickname: 'Vios', brand: 'Toyota', model: 'Vios', year: 2019, powertrain: 'gas' as const, unit: 'km' as const, startOdometer: 45000 }

afterEach(async () => {
  await Dexie.delete(`talaride_${LOCAL}`)
  await Dexie.delete(`talaride_${ACCOUNT}`)
})

describe('migrateLocalData', () => {
  it('re-derives stable ids for the account, rewrites references, queues every row, drops the local profile', async () => {
    const from = openUserDb(LOCAL)
    const to = openUserDb(ACCOUNT)
    const rules = templateFor('gas').map((r) => ({ ...r, include: true }))
    const vehicleId = await createVehicleWithSchedule(from, LOCAL, { ...base, rules })
    await saveRow(from, 'profiles', { id: LOCAL, timezone: 'Asia/Manila' }, LOCAL)
    await saveRow(from, 'pre_trip_checks', { vehicleId } as any, LOCAL)
    const localRows = (await Promise.all(['vehicles', 'odometer_readings', 'part_types', 'service_rules', 'pre_trip_checks']
      .map((t) => from.table(t).count()))).reduce((a, b) => a + b, 0)

    const copied = await migrateLocalData(from, to, ACCOUNT)

    expect(copied).toBe(localRows)
    expect(await to.outbox.count()).toBe(copied)
    expect(await to.table('profiles').count()).toBe(0)
    const copiedChecks = await to.table('pre_trip_checks').toArray()
    expect(copiedChecks).toHaveLength(1)
    expect(copiedChecks[0].ownerId).toBe(ACCOUNT)
    expect((await to.outbox.toArray()).some((o) => o.table === 'pre_trip_checks' && o.id === copiedChecks[0].id)).toBe(true)
    const oil = (await to.table('part_types').toArray()).find((p) => p.name === 'Engine oil & filter')
    expect(oil.id).toBe(await stableId(ACCOUNT, 'engine oil & filter'))
    const toRules = await to.table('service_rules').where('vehicleId').equals(vehicleId).toArray()
    const partIds = new Set((await to.table('part_types').toArray()).map((p) => p.id))
    expect(toRules.every((r) => partIds.has(r.partTypeId) && r.ownerId === ACCOUNT && r.version === 0)).toBe(true)
    from.close(); to.close()
  })

  it('keeps rows the account DB already has', async () => {
    const from = openUserDb(LOCAL)
    const to = openUserDb(ACCOUNT)
    await saveRow(from, 'vehicles', { id: 'v1', nickname: 'Local' }, LOCAL)
    await to.table('vehicles').put({ id: 'v1', nickname: 'Synced', version: 3 })

    expect(await migrateLocalData(from, to, ACCOUNT)).toBe(0)
    expect((await to.table('vehicles').get('v1')).nickname).toBe('Synced')
    from.close(); to.close()
  })
})
