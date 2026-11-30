import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, type TalaDb } from '@/lib/local/repo'
import { fullPhoto, uploadPendingBlobs } from '@/lib/sync/uploads'

let db: TalaDb
let n = 0
let name = ''
beforeEach(async () => {
  name = `up${n++}`
  db = openUserDb(name)
  await db.table('attachments').bulkPut([
    { id: 'synced', ownerId: 'u1', version: 2 },
    { id: 'unsynced', ownerId: 'u1', version: 0 },
  ])
  await db.blobs.bulkPut([{ id: 'synced', blob: new Blob(['full']) }, { id: 'unsynced', blob: new Blob(['full']) }])
})
afterEach(async () => {
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

describe('uploadPendingBlobs', () => {
  it('uploads only synced attachments, to ownerId/attachmentId, and swaps in the thumbnail', async () => {
    const upload = vi.fn().mockResolvedValue(undefined)
    const thumb = new Blob(['tt'])
    await uploadPendingBlobs(db, upload, async () => thumb)
    expect(upload).toHaveBeenCalledTimes(1)
    expect(upload.mock.calls[0][0]).toBe('u1/synced')
    const b: any = await db.blobs.get('synced')
    expect(b.uploaded).toBe(true)
    expect(b.blob.size).toBe(2)
    expect(((await db.blobs.get('unsynced')) as any).uploaded).toBeUndefined()
  })

  it('skips and removes blobs whose attachment was soft-deleted', async () => {
    await db.table('attachments').put({ id: 'gone', ownerId: 'u1', version: 2, deletedAt: '2026-01-01T00:00:00Z' })
    await db.blobs.put({ id: 'gone', blob: new Blob(['full']) })
    const upload = vi.fn().mockResolvedValue(undefined)
    await uploadPendingBlobs(db, upload, async () => new Blob(['t']))
    expect(upload.mock.calls.map((c) => c[0])).toEqual(['u1/synced'])
    expect(await db.blobs.get('gone')).toBeUndefined()
  })

  it('keeps the blob for retry when upload fails', async () => {
    const full = 4
    await uploadPendingBlobs(db, vi.fn().mockRejectedValue(new Error('offline')), async () => new Blob(['t']))
    const b: any = await db.blobs.get('synced')
    expect(b.uploaded).toBeUndefined()
    expect(b.blob.size).toBe(full)
  })

  it('marks uploaded and keeps the full blob when no thumbnail can be made; skips uploaded ones next run', async () => {
    const upload = vi.fn().mockResolvedValue(undefined)
    await uploadPendingBlobs(db, upload, async () => { throw new Error('no canvas') })
    expect(((await db.blobs.get('synced')) as any).uploaded).toBe(true)
    await uploadPendingBlobs(db, upload, async () => new Blob())
    expect(upload).toHaveBeenCalledTimes(1)
  })
})

describe('fullPhoto', () => {
  const sign = vi.fn(async () => 'https://signed')
  it('uses the local full blob until it is uploaded', async () => {
    const blob = new Blob(['full'])
    expect(await fullPhoto({ blob }, false, sign)).toBe(blob)
    expect(sign).not.toHaveBeenCalled()
  })
  it('signs a URL once uploaded (or when no local blob), only when online', async () => {
    expect(await fullPhoto({ blob: new Blob(['thumb']), uploaded: true }, true, sign)).toBe('https://signed')
    expect(await fullPhoto(undefined, true, sign)).toBe('https://signed')
    expect(await fullPhoto({ blob: new Blob(['thumb']), uploaded: true }, false, sign)).toBeNull()
  })
})
