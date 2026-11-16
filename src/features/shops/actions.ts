import type { Shop } from '@/lib/domain/types'
import { stableId } from '@/lib/local/ids'
import { saveRow, softDelete, type TalaDb } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'
import { safeExternalUrl, type ShopCandidate } from '@/lib/places/map'

export type ShopInput = { name: string; phone: string; messengerUrl: string; address: string; notes: string }

/** Field errors; empty object = valid. */
export const validateShop = (f: ShopInput): Partial<Record<keyof ShopInput, string>> => {
  const e: Partial<Record<keyof ShopInput, string>> = {}
  if (!f.name.trim()) e.name = 'Required'
  else if (f.name.trim().length > 120) e.name = 'Max 120 characters'
  if (f.phone.trim() && !/^[+\d][\d\s-]{5,}$/.test(f.phone.trim())) e.phone = 'Digits, spaces and dashes only, e.g. 0917 123 4567'
  if (f.messengerUrl.trim() && !safeExternalUrl(f.messengerUrl)) e.messengerUrl = 'Enter a full link starting with https://'
  return e
}

export const saveShop = async (db: TalaDb, ownerId: string, input: ShopInput, id?: string): Promise<string> => {
  const row = await saveRow<Shop>(db, 'shops', {
    ...(id && { id }), name: input.name.trim(), phone: input.phone.trim(), messengerUrl: input.messengerUrl.trim(),
    address: input.address.trim(), notes: input.notes.trim(),
  }, ownerId)
  requestSync()
  return row.id
}

/** Soft delete. Past events keep shopId and history still shows the name (it reads soft-deleted shop rows). */
export const deleteShop = async (db: TalaDb, id: string): Promise<void> => {
  await softDelete(db, 'shops', id)
  requestSync()
}

/**
 * Save a nearby result to My shops. A live shop with the same googlePlaceId wins (returned, nothing written);
 * otherwise the id is derived from the place so two devices converge. The id is computed before any Dexie work.
 */
export const saveNearbyShop = async (db: TalaDb, ownerId: string, c: ShopCandidate): Promise<string> => {
  const existing = ((await db.table('shops').toArray()) as Shop[]).find((s) => !s.deletedAt && s.googlePlaceId === c.placeId)
  if (existing) return existing.id
  const id = await stableId(ownerId, `place:${c.placeId}`)
  // Existing row (e.g. soft-deleted, or synced from another device): keep the owner's notes and messenger.
  const fresh = (await db.table('shops').get(id)) == null
  await saveRow<Shop>(db, 'shops', {
    id, name: c.name, address: c.address, phone: c.phone ?? '', lat: c.lat, lng: c.lng, googlePlaceId: c.placeId, deletedAt: null,
    ...(fresh && { messengerUrl: '', notes: '' }),
  }, ownerId)
  requestSync()
  return id
}
