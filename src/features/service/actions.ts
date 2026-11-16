import { resolveOdometer, toKm } from '@/lib/domain/units'
import type { PartCondition, OdometerReading, PartType, ServiceEvent, ServiceItem, ServiceRule, Vehicle, Attachment } from '@/lib/domain/types'
import { stableId } from '@/lib/local/ids'
import { compressImage } from '@/lib/local/images'
import { saveRow, type TalaDb } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'

export type ItemInput = {
  /** Existing item id when editing an event; omitted for new items. */
  id?: string
  partTypeId?: string; newPartTypeName?: string; description?: string; partReplaced: boolean
  partBrand?: string; partNumber?: string; partCondition?: PartCondition | ''
  cost: number; warrantyMonths?: number; warrantyDistance?: number
}
export type ServiceInput = {
  vehicleId: string; date: string; odometer: number; category: 'maintenance' | 'repair'; shopId?: string
  laborCost: number; totalOverride?: number; notes?: string; photos?: Blob[]; items: ItemInput[]
}

const money = (n: number) => Math.round(n * 100) / 100

const SERVICE_TABLES = ['vehicles', 'service_rules', 'service_events', 'service_items', 'odometer_readings', 'part_types', 'attachments'] as const

/** The odometer reading logService wrote for an event (readings carry no event id; match on what it wrote). */
const readingOf = (rows: OdometerReading[], ev: ServiceEvent) =>
  rows.find((r) => !r.deletedAt && r.source === 'service' && r.readOn === ev.date && r.valueKm === ev.odometerKm)

/**
 * Writes (or, with eventId, rewrites) event, items, odometer reading, new part types and photos in one
 * transaction; syncs after commit. On edit, items missing from input are soft-deleted and an item keeps its
 * rule link unless its part type changed.
 */
const writeService = async (db: TalaDb, ownerId: string, input: ServiceInput, eventId?: string): Promise<string> => {
  if (!input.items.length) throw new Error('Add at least one item')
  // Everything async-but-not-Dexie (crypto, canvas) happens before the transaction opens.
  const newIds = new Map<string, string>()
  for (const it of input.items) {
    const key = it.newPartTypeName?.trim().toLowerCase()
    if (key && !newIds.has(key)) newIds.set(key, await stableId(ownerId, key))
  }
  const photos = await Promise.all((input.photos ?? []).map((p) => compressImage(p).catch(() => p)))

  const id = await db.transaction('rw', [...SERVICE_TABLES.map((t) => db.table(t)), db.outbox, db.blobs], async () => {
      const veh: Vehicle | undefined = await db.table('vehicles').get(input.vehicleId)
      if (!veh) throw new Error('Vehicle not found')
      const old: ServiceEvent | undefined = eventId ? await db.table('service_events').get(eventId) : undefined
      if (eventId && (!old || old.deletedAt)) throw new Error('Service not found')
      const oldItems: ServiceItem[] = old
        ? ((await db.table('service_items').where('eventId').equals(old.id).toArray()) as ServiceItem[]).filter((i) => !i.deletedAt)
        : []
      const readingsOfVehicle = async (v: string): Promise<OdometerReading[]> => db.table('odometer_readings').where('vehicleId').equals(v).toArray()
      const prior = await readingsOfVehicle(veh.id)
      const oldReading = old ? readingOf(await readingsOfVehicle(old.vehicleId), old) : undefined
      const ownReading = oldReading?.vehicleId === veh.id ? oldReading : undefined // else the vehicle changed: replace it
      // An edited event is not compared against its own (possibly typo) reading.
      const highs = prior.filter((r) => !r.deletedAt && !r.flaggedLower && r.id !== oldReading?.id).map((r) => r.valueKm)
      const { km: odometerKm, lower } = resolveOdometer(input.odometer, veh.unit, highs.length ? Math.max(...highs) : null)
      const live: PartType[] = (await db.table('part_types').toArray()).filter((p) => !p.deletedAt)
      const byName = new Map(live.map((p) => [p.name.trim().toLowerCase(), p.id]))
      const rules: ServiceRule[] = (await db.table('service_rules').where('vehicleId').equals(veh.id).toArray())
        .filter((r: ServiceRule) => r.active && !r.deletedAt)

      const resolved: string[] = []
      for (const it of input.items) {
        if (it.partTypeId) { resolved.push(it.partTypeId); continue }
        const name = it.newPartTypeName!.trim()
        const key = name.toLowerCase()
        let ptId = byName.get(key)
        if (!ptId) {
          ptId = (await saveRow<PartType>(db, 'part_types', { id: newIds.get(key)!, name, deletedAt: null }, ownerId)).id
          byName.set(key, ptId)
        }
        resolved.push(ptId)
      }

      const partsCost = money(input.items.reduce((s, i) => s + i.cost, 0))
      const ev = await saveRow<ServiceEvent>(db, 'service_events', {
        ...(old ? { id: old.id } : {}),
        vehicleId: veh.id, date: input.date, odometerKm, category: input.category, shopId: input.shopId || null,
        laborCost: input.laborCost, partsCost, total: input.totalOverride ?? money(input.laborCost + partsCost), notes: input.notes ?? '',
      }, ownerId)
      const now = new Date().toISOString()
      const kept = new Set(input.items.map((i) => i.id).filter(Boolean))
      for (const it of oldItems) if (!kept.has(it.id)) await saveRow<ServiceItem>(db, 'service_items', { id: it.id, deletedAt: now }, ownerId)
      const linkFor = (pt: string) => rules.find((r) => r.partTypeId === pt)?.id ?? null
      for (const [i, it] of input.items.entries()) {
        const prev = it.id ? oldItems.find((o) => o.id === it.id) : undefined
        await saveRow<ServiceItem>(db, 'service_items', {
          ...(prev ? { id: prev.id } : {}),
          eventId: ev.id, partTypeId: resolved[i],
          ruleId: prev && prev.partTypeId === resolved[i] && old!.vehicleId === veh.id ? prev.ruleId ?? null : linkFor(resolved[i]),
          description: it.description ?? '', partReplaced: it.partReplaced, partBrand: it.partBrand ?? '', partNumber: it.partNumber ?? '',
          partCondition: it.partCondition || null, cost: it.cost, warrantyMonths: it.warrantyMonths ?? null,
          warrantyDistanceKm: it.warrantyDistance == null ? null : toKm(it.warrantyDistance, veh.unit),
        }, ownerId)
      }
      if (oldReading && !ownReading) await saveRow<OdometerReading>(db, 'odometer_readings', { id: oldReading.id, deletedAt: now }, ownerId)
      await saveRow<OdometerReading>(db, 'odometer_readings', {
        ...(ownReading ? { id: ownReading.id } : {}),
        vehicleId: veh.id, readOn: input.date, valueKm: odometerKm, source: 'service', flaggedLower: lower,
      }, ownerId)
      for (const p of photos) {
        const a = crypto.randomUUID()
        await saveRow<Attachment>(db, 'attachments', {
          id: a, parentType: 'service_event', parentId: ev.id, storagePath: `${ownerId}/${a}`, mime: p.type, sizeBytes: p.size,
        }, ownerId)
        await db.blobs.put({ id: a, blob: p })
      }
      return ev.id
    })
  requestSync()
  return id
}

export const logService = (db: TalaDb, ownerId: string, input: ServiceInput): Promise<string> => writeService(db, ownerId, input)

/** Edit an existing event. Items carry their id; items left out are removed. */
export const updateServiceEvent = (db: TalaDb, ownerId: string, eventId: string, input: ServiceInput): Promise<string> =>
  writeService(db, ownerId, input, eventId)

/** Soft-delete an event, its items and its service odometer reading together. */
export const deleteServiceEvent = async (db: TalaDb, ownerId: string, eventId: string): Promise<void> => {
  await db.transaction('rw', [db.table('service_events'), db.table('service_items'), db.table('odometer_readings'), db.outbox], async () => {
    const ev: ServiceEvent | undefined = await db.table('service_events').get(eventId)
    if (!ev || ev.deletedAt) return
    const now = new Date().toISOString()
    await saveRow<ServiceEvent>(db, 'service_events', { id: ev.id, deletedAt: now }, ownerId)
    for (const it of (await db.table('service_items').where('eventId').equals(ev.id).toArray()) as ServiceItem[]) {
      if (!it.deletedAt) await saveRow<ServiceItem>(db, 'service_items', { id: it.id, deletedAt: now }, ownerId)
    }
    const r = readingOf(await db.table('odometer_readings').where('vehicleId').equals(ev.vehicleId).toArray(), ev)
    if (r) await saveRow<OdometerReading>(db, 'odometer_readings', { id: r.id, deletedAt: now }, ownerId)
  })
  requestSync()
}
