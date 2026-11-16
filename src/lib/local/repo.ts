import type { LinkedEvent } from '@/lib/domain/due'
import type { Reading } from '@/lib/domain/odometer'
import type { ServiceEvent, ServiceItem, OdometerReading } from '@/lib/domain/types'
import { type SyncedTable, type TalaDb } from './db'

export * from './db'

/** Merge partial into the existing row (or a fresh version-0 one) and queue it in the outbox, atomically. */
export const saveRow = <T>(
  db: TalaDb,
  table: SyncedTable,
  row: Partial<T> & { id?: string },
  ownerId: string,
): Promise<T> =>
  db.transaction('rw', [db.table(table), db.outbox], async () => {
    const id = row.id ?? crypto.randomUUID()
    const now = new Date().toISOString()
    const existing = await db.table(table).get(id)
    const merged = {
      version: 0,
      deletedAt: null,
      lastOpId: null,
      createdAt: now,
      ...existing,
      ...row,
      id,
      ownerId,
    } as any
    merged.updatedAt = now
    await db.table(table).put(merged)
    await db.outbox.add({
      table, id, opId: crypto.randomUUID(), payload: merged, baseVersion: merged.version, attempts: 0,
    })
    return merged as T
  })

export const softDelete = async (db: TalaDb, table: SyncedTable, id: string): Promise<void> => {
  const row = await db.table(table).get(id)
  if (!row) return
  await saveRow(db, table, { id, deletedAt: new Date().toISOString() }, row.ownerId)
}

export const linkedEventsFor = async (db: TalaDb, ruleId: string): Promise<LinkedEvent[]> => {
  const items: ServiceItem[] = await db.table('service_items').where('ruleId').equals(ruleId).toArray()
  const byEvent = new Map<string, ServiceItem[]>()
  for (const it of items) byEvent.set(it.eventId, [...(byEvent.get(it.eventId) ?? []), it])
  const out: LinkedEvent[] = []
  for (const [eventId, its] of byEvent) {
    const ev: ServiceEvent | undefined = await db.table('service_events').get(eventId)
    if (!ev) continue
    out.push({
      date: ev.date,
      odometerKm: ev.odometerKm,
      deleted: !!ev.deletedAt || its.every((i) => !!i.deletedAt),
    })
  }
  return out
}

export const readingsFor = async (db: TalaDb, vehicleId: string): Promise<Reading[]> => {
  const rows: OdometerReading[] = await db.table('odometer_readings').where('vehicleId').equals(vehicleId).toArray()
  return rows.map((r) => ({ readOn: r.readOn, valueKm: r.valueKm, flaggedLower: r.flaggedLower, deleted: !!r.deletedAt }))
}

export type Unsynced = { changes: number; conflicts: number; photos: number }

/** What only this device has: queued changes, unresolved conflicts and photos not yet uploaded. */
export const unsyncedCounts = async (db: TalaDb): Promise<Unsynced> => ({
  changes: await db.outbox.count(),
  conflicts: await db.conflicts.count(),
  photos: await db.blobs.filter((b) => !b.uploaded).count(),
})

/** Confirm text naming each nonzero count, or null when nothing would be lost. */
export const lossMessage = (u: Unsynced, what: string): string | null => {
  const n = (k: number, one: string, many: string) => (k ? [`${k} ${k === 1 ? one : many}`] : [])
  const parts = [
    ...n(u.changes, 'unsynced change', 'unsynced changes'),
    ...n(u.conflicts, 'unresolved conflict', 'unresolved conflicts'),
    ...n(u.photos, 'receipt photo not yet uploaded', 'receipt photos not yet uploaded'),
  ]
  if (!parts.length) return null
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  return `You have ${list}. ${what} and lose them?`
}
