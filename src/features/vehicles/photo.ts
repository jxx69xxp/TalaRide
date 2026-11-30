'use client'
import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Attachment } from '@/lib/domain/types'
import { compressImage } from '@/lib/local/images'
import { saveRow, type TalaDb } from '@/lib/local/repo'
import { getSupabase } from '@/lib/supabase/browser'
import { requestSync } from '@/lib/sync/engine'

/** The vehicle's live photo attachment (newest wins if two devices raced). */
export const vehiclePhoto = async (db: TalaDb, vehicleId: string): Promise<Attachment | undefined> =>
  ((await db.table('attachments').where('parentId').equals(vehicleId).toArray()) as Attachment[])
    .filter((a) => a.parentType === 'vehicle' && !a.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]

const UPLOADABLE = /^image\/(jpeg|png|webp|heic)$/

/** Replace the vehicle photo. Compressed before the transaction (canvas work would close a Dexie transaction). */
export const setVehiclePhoto = async (db: TalaDb, ownerId: string, vehicleId: string, file: Blob): Promise<string> => {
  const blob = await compressImage(file).catch(() => {
    if (!UPLOADABLE.test(file.type)) throw new Error('Use a JPG, PNG or WebP photo')
    return file
  })
  const id = crypto.randomUUID()
  await db.transaction('rw', [db.table('attachments'), db.outbox, db.blobs], async () => {
    const now = new Date().toISOString()
    const old = ((await db.table('attachments').where('parentId').equals(vehicleId).toArray()) as Attachment[])
      .filter((a) => a.parentType === 'vehicle' && !a.deletedAt)
    for (const a of old) {
      await saveRow<Attachment>(db, 'attachments', { id: a.id, deletedAt: now }, ownerId)
      await db.blobs.delete(a.id)
    }
    await saveRow<Attachment>(db, 'attachments', {
      id, parentType: 'vehicle', parentId: vehicleId, storagePath: `${ownerId}/${id}`, mime: blob.type, sizeBytes: blob.size,
    }, ownerId)
    await db.blobs.put({ id, blob })
  })
  requestSync()
  return id
}

export const removeVehiclePhoto = async (db: TalaDb, ownerId: string, vehicleId: string): Promise<void> => {
  await db.transaction('rw', [db.table('attachments'), db.outbox, db.blobs], async () => {
    const a = await vehiclePhoto(db, vehicleId)
    if (!a) return
    await saveRow<Attachment>(db, 'attachments', { id: a.id, deletedAt: new Date().toISOString() }, ownerId)
    await db.blobs.delete(a.id)
  })
  requestSync()
}

/**
 * Displayable URL for the vehicle photo: the local blob (full size, or the thumbnail kept after upload) first,
 * else a short-lived signed URL when online (photo added on another device). null = no photo / not reachable.
 */
export const useVehiclePhotoUrl = (db: TalaDb, vehicleId: string | undefined): string | null => {
  const found = useLiveQuery(async () => {
    if (!vehicleId) return null
    const att = await vehiclePhoto(db, vehicleId)
    if (!att) return null
    const local = await db.blobs.get(att.id)
    return { att, blob: local?.blob instanceof Blob ? (local.blob as Blob) : null }
  }, [db, vehicleId])
  // Local blob -> object URL derived during render, revoked when it changes; remote -> signed URL fetched async.
  const blob = found?.blob ?? null
  const localUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  useEffect(() => () => { if (localUrl) URL.revokeObjectURL(localUrl) }, [localUrl])
  const remotePath = found && !found.blob ? found.att.storagePath : null
  const [signed, setSigned] = useState<{ path: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!remotePath || !navigator.onLine) return
    let live = true
    void getSupabase().storage.from('attachments').createSignedUrl(remotePath, 3600)
      .then(({ data }) => live && setSigned({ path: remotePath, url: data?.signedUrl ?? null }))
    return () => { live = false }
  }, [remotePath])
  const url = localUrl ?? (remotePath && signed?.path === remotePath ? signed.url : null)
  return url
}
