import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, type TalaDb } from '@/lib/local/repo'

const compress = vi.fn()
vi.mock('@/lib/local/images', () => ({ compressImage: (...a: unknown[]) => compress(...a) }))
vi.mock('@/lib/sync/engine', () => ({ requestSync: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ getSupabase: vi.fn() }))
import { removeVehiclePhoto, setVehiclePhoto, vehiclePhoto } from '@/features/vehicles/photo'

let db: TalaDb
let n = 0
let name = ''
beforeEach(() => { name = `ph${n++}`; db = openUserDb(name); compress.mockReset() })
afterEach(async () => { db.close(); await Dexie.delete(`talaride_${name}`) })

const jpeg = () => new Blob(['x'], { type: 'image/jpeg' })

describe('vehicle photo', () => {
  it('replacing a photo deletes the old blob in the same go', async () => {
    compress.mockResolvedValue(jpeg())
    const a = await setVehiclePhoto(db, 'u1', 'v1', new Blob(['1']))
    const b = await setVehiclePhoto(db, 'u1', 'v1', new Blob(['2']))
    expect(await db.blobs.get(a)).toBeUndefined()
    expect(await db.blobs.get(b)).toBeTruthy()
    expect((await vehiclePhoto(db, 'v1'))?.id).toBe(b)
  })

  it('removing a photo deletes its blob', async () => {
    compress.mockResolvedValue(jpeg())
    const a = await setVehiclePhoto(db, 'u1', 'v1', new Blob(['1']))
    await removeVehiclePhoto(db, 'u1', 'v1')
    expect(await db.blobs.get(a)).toBeUndefined()
    expect(await vehiclePhoto(db, 'v1')).toBeUndefined()
  })

  it('rejects a file that cannot be compressed and is not an uploadable type', async () => {
    compress.mockRejectedValue(new Error('decode'))
    await expect(setVehiclePhoto(db, 'u1', 'v1', new Blob(['x'], { type: 'image/gif' }))).rejects.toThrow('Use a JPG, PNG or WebP photo')
    expect(await db.blobs.count()).toBe(0)
    await expect(setVehiclePhoto(db, 'u1', 'v1', new Blob(['x'], { type: 'image/png' }))).resolves.toBeTruthy()
  })
})
