import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, type TalaDb } from '@/lib/local/repo'
import { BLOWBAGETS, checksFor, deleteCheck, latestCheck, passedCount, saveCheck } from '@/features/checklist/actions'
import { removeVehiclePhoto, setVehiclePhoto, vehiclePhoto } from '@/features/vehicles/photo'
import { migrateLocalData } from '@/lib/local/localMode'

vi.mock('@/lib/local/images', () => ({ compressImage: async (b: Blob) => b }))

const OWNER = '33333333-3333-4333-8333-333333333333'
let db: TalaDb
let n = 0
let name = ''
beforeEach(() => {
  name = `g${n++}`
  db = openUserDb(name)
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

describe('pre-trip checks', () => {
  it('saves all ten keys as booleans, drops unknown keys, queues it, newest first', async () => {
    const a = await saveCheck(db, OWNER, { vehicleId: 'v1', checkedOn: '2026-11-10', items: { battery: true, oil: true, bogus: true } as any })
    expect(Object.keys(a.items)).toEqual(BLOWBAGETS.map((b) => b.key))
    expect(passedCount(a)).toBe(2)
    await saveCheck(db, OWNER, { vehicleId: 'v1', checkedOn: '2026-11-16', items: {} })
    await saveCheck(db, OWNER, { vehicleId: 'v2', checkedOn: '2026-11-17', items: {} })
    expect((await latestCheck(db, 'v1'))!.checkedOn).toBe('2026-11-16')
    expect(await db.outbox.where('table').equals('pre_trip_checks').count()).toBe(3)
    await deleteCheck(db, a.id)
    expect((await checksFor(db, 'v1')).map((c) => c.checkedOn)).toEqual(['2026-11-16'])
  })
})

describe('vehicle photo', () => {
  it('set keeps one live photo with a local blob; remove soft-deletes it', async () => {
    const first = await setVehiclePhoto(db, OWNER, 'v1', new Blob(['a'], { type: 'image/jpeg' }))
    const second = await setVehiclePhoto(db, OWNER, 'v1', new Blob(['b'], { type: 'image/jpeg' }))
    expect((await vehiclePhoto(db, 'v1'))!.id).toBe(second)
    expect((await db.table('attachments').get(first)).deletedAt).toBeTruthy()
    expect(await db.blobs.get(second)).toBeTruthy()
    const att = await db.table('attachments').get(second)
    expect(att).toMatchObject({ parentType: 'vehicle', parentId: 'v1', storagePath: `${OWNER}/${second}` })
    await removeVehiclePhoto(db, OWNER, 'v1')
    expect(await vehiclePhoto(db, 'v1')).toBeUndefined()
  })
})

describe('local mode', () => {
  it('moves pre-trip checks and vehicle photos into the account', async () => {
    const to = openUserDb(`${name}_to`)
    await saveRow(db, 'vehicles', { id: 'v1', nickname: 'Bike', bodyType: 'motorcycle' }, 'local')
    await saveCheck(db, 'local', { vehicleId: 'v1', items: { gas: true } })
    await setVehiclePhoto(db, 'local', 'v1', new Blob(['x'], { type: 'image/jpeg' }))
    await migrateLocalData(db, to, OWNER)
    expect(await to.table('pre_trip_checks').count()).toBe(1)
    expect((await to.table('vehicles').get('v1')).bodyType).toBe('motorcycle')
    expect((await vehiclePhoto(to, 'v1'))!.storagePath).toMatch(new RegExp(`^${OWNER}/`))
    to.close()
    await Dexie.delete(`talaride_${name}_to`)
  })
})
