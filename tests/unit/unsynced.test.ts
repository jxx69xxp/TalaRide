import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { lossMessage, openUserDb, saveRow, unsyncedCounts, type TalaDb } from '@/lib/local/repo'

let db: TalaDb
let n = 0
beforeEach(() => { db = openUserDb(`l${n++}`) })
afterEach(async () => {
  db.close()
  await Dexie.delete(db.name)
})

describe('unsyncedCounts', () => {
  it('counts outbox entries, conflicts and blobs not yet uploaded', async () => {
    expect(await unsyncedCounts(db)).toEqual({ changes: 0, conflicts: 0, photos: 0 })
    await saveRow(db, 'vehicles', { nickname: 'A' }, 'u1')
    await saveRow(db, 'vehicles', { nickname: 'B' }, 'u1')
    await db.conflicts.put({ table: 'vehicles', id: 'x' })
    await db.blobs.bulkPut([{ id: 'p1', blob: new Blob(['a']) }, { id: 'p2', blob: new Blob(['b']), uploaded: true }])
    expect(await unsyncedCounts(db)).toEqual({ changes: 2, conflicts: 1, photos: 1 })
  })
})

describe('lossMessage', () => {
  it('is null when nothing would be lost', () => {
    expect(lossMessage({ changes: 0, conflicts: 0, photos: 0 }, 'Sign out')).toBeNull()
  })
  it('names each nonzero count with correct plurals', () => {
    expect(lossMessage({ changes: 2, conflicts: 1, photos: 3 }, 'Sign out')).toBe(
      'You have 2 unsynced changes, 1 unresolved conflict and 3 receipt photos not yet uploaded. Sign out and lose them?')
    expect(lossMessage({ changes: 0, conflicts: 2, photos: 1 }, 'Clear local data')).toBe(
      'You have 2 unresolved conflicts and 1 receipt photo not yet uploaded. Clear local data and lose them?')
    expect(lossMessage({ changes: 1, conflicts: 0, photos: 0 }, 'Sign out')).toBe('You have 1 unsynced change. Sign out and lose them?')
  })
})
