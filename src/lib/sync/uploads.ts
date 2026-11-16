import type { TalaDb } from '@/lib/local/db'
import { compressImage } from '@/lib/local/images'

export type Upload = (path: string, blob: Blob) => Promise<void>
const THUMB = 320

/**
 * Upload full-size blobs whose attachment row has synced (version > 0) to `${ownerId}/${attachmentId}`,
 * then keep only a thumbnail locally. A failed upload leaves the blob for the next run.
 */
export const uploadPendingBlobs = async (
  db: TalaDb, upload: Upload, thumb: (b: Blob) => Promise<Blob> = (b) => compressImage(b, THUMB, 0.7),
): Promise<void> => {
  for (const row of await db.blobs.toArray()) {
    if (row.uploaded || !(row.blob instanceof Blob)) continue
    const att: any = await db.table('attachments').get(row.id)
    if (!att || !(att.version > 0)) continue
    try {
      await upload(`${att.ownerId}/${row.id}`, row.blob)
    } catch {
      continue
    }
    // Thumbnail needs a canvas; without one keep the full blob and just mark it done.
    const small = await thumb(row.blob).catch(() => null)
    await db.blobs.put({ id: row.id, blob: small ?? row.blob, uploaded: true })
  }
}
