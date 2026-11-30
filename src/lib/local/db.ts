import Dexie, { type Table } from 'dexie'

export type SyncedTable =
  | 'vehicles' | 'odometer_readings' | 'service_rules' | 'service_events'
  | 'service_items' | 'shops' | 'part_types' | 'attachments' | 'profiles' | 'pre_trip_checks'

export const SYNCED_TABLES: SyncedTable[] = [
  'vehicles', 'odometer_readings', 'service_rules', 'service_events',
  'service_items', 'shops', 'part_types', 'attachments', 'profiles', 'pre_trip_checks',
]

export type OutboxEntry = {
  seq?: number
  table: SyncedTable
  id: string
  opId: string
  payload: object
  baseVersion: number
  attempts: number
  lastError?: string
}

export type LocalRow = { id: string; version: number; _needsAttention?: boolean; [k: string]: unknown }

export type TalaDb = Dexie & {
  outbox: Table<OutboxEntry, number>
  meta: Table<{ k: string; v: unknown }, string>
  conflicts: Table<{ table: SyncedTable; id: string; [k: string]: unknown }, [string, string]>
  blobs: Table<{ id: string; [k: string]: unknown }, string>
}

export const openUserDb = (userId: string): TalaDb => {
  const db = new Dexie(`talaride_${userId}`) as TalaDb
  db.version(1).stores({
    vehicles: 'id',
    odometer_readings: 'id, vehicleId',
    service_rules: 'id, vehicleId, partTypeId',
    service_events: 'id, vehicleId',
    service_items: 'id, eventId, ruleId, partTypeId',
    shops: 'id',
    part_types: 'id',
    attachments: 'id',
    profiles: 'id',
    outbox: '++seq, [table+id]',
    meta: 'k',
    conflicts: '[table+id]',
    blobs: 'id',
  })
  // v2: pre-trip checks; attachments indexed by parent for vehicle photos.
  db.version(2).stores({ pre_trip_checks: 'id, vehicleId', attachments: 'id, parentId' })
  return db
}
