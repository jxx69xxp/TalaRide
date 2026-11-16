import { resolveOdometer, toKm } from '@/lib/domain/units'
import type { OdometerReading, PartType, ServiceEvent, ServiceItem, ServiceRule, Vehicle, Attachment } from '@/lib/domain/types'
import { stableId } from '@/lib/local/ids'
import { compressImage } from '@/lib/local/images'
import { saveRow, type TalaDb } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'

export type ItemInput = {
  partTypeId?: string; newPartTypeName?: string; description?: string; partReplaced: boolean
  partBrand?: string; partNumber?: string; partCondition?: 'oem' | 'aftermarket' | 'used' | 'refurbished' | ''
  cost: number; warrantyMonths?: number; warrantyDistance?: number
}
export type ServiceInput = {
  vehicleId: string; date: string; odometer: number; category: 'maintenance' | 'repair'; shopId?: string
  laborCost: number; totalOverride?: number; notes?: string; photos?: Blob[]; items: ItemInput[]
}

const money = (n: number) => Math.round(n * 100) / 100

/** Writes event, items, odometer reading, new part types and photos in one transaction; syncs after commit. */
export const logService = async (db: TalaDb, ownerId: string, input: ServiceInput): Promise<string> => {
  if (!input.items.length) throw new Error('Add at least one item')
  // Everything async-but-not-Dexie (crypto, canvas) happens before the transaction opens.
  const newIds = new Map<string, string>()
  for (const it of input.items) {
    const key = it.newPartTypeName?.trim().toLowerCase()
    if (key && !newIds.has(key)) newIds.set(key, await stableId(ownerId, key))
  }
  const photos = await Promise.all((input.photos ?? []).map((p) => compressImage(p).catch(() => p)))

  const id = await db.transaction('rw',
    [db.table('vehicles'), db.table('service_rules'), db.table('service_events'), db.table('service_items'),
      db.table('odometer_readings'), db.table('part_types'), db.table('attachments'), db.outbox, db.blobs], async () => {
      const veh: Vehicle | undefined = await db.table('vehicles').get(input.vehicleId)
      if (!veh) throw new Error('Vehicle not found')
      const prior: OdometerReading[] = await db.table('odometer_readings').where('vehicleId').equals(veh.id).toArray()
      const highs = prior.filter((r) => !r.deletedAt && !r.flaggedLower).map((r) => r.valueKm)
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
        vehicleId: veh.id, date: input.date, odometerKm, category: input.category, shopId: input.shopId || null,
        laborCost: input.laborCost, partsCost, total: input.totalOverride ?? money(input.laborCost + partsCost), notes: input.notes ?? '',
      }, ownerId)
      for (const [i, it] of input.items.entries()) {
        await saveRow<ServiceItem>(db, 'service_items', {
          eventId: ev.id, partTypeId: resolved[i], ruleId: rules.find((r) => r.partTypeId === resolved[i])?.id ?? null,
          description: it.description ?? '', partReplaced: it.partReplaced, partBrand: it.partBrand ?? '', partNumber: it.partNumber ?? '',
          partCondition: it.partCondition ?? '', cost: it.cost, warrantyMonths: it.warrantyMonths ?? null,
          warrantyDistanceKm: it.warrantyDistance == null ? null : toKm(it.warrantyDistance, veh.unit),
        }, ownerId)
      }
      await saveRow<OdometerReading>(db, 'odometer_readings', {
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
