import { DEFAULT_PART_TYPES, type TemplateRule, type Powertrain } from '@/lib/domain/templates'
import type { BodyType } from '@/lib/domain/types'
import { resolveOdometer, toKm, type Unit } from '@/lib/domain/units'
import { todayIn } from '@/lib/domain/dates'
import type { OdometerReading, PartType, ServiceRule, Vehicle } from '@/lib/domain/types'
import { stableId } from '@/lib/local/ids'
import { saveRow, type TalaDb } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'

export const DEFAULT_TZ = 'Asia/Manila'

/** Lower-cased name -> id. Reuses live local rows case-insensitively (the server rejects duplicates), creates missing defaults. */
export const defaultIds = async (ownerId: string): Promise<Map<string, string>> =>
  new Map(await Promise.all(DEFAULT_PART_TYPES.map(async (n) => [n.toLowerCase(), await stableId(ownerId, n.toLowerCase())] as const)))

/** `ids` must be computed before any transaction: Web Crypto is not a Dexie promise and would close it early. */
export const ensurePartTypes = async (db: TalaDb, ownerId: string, ids?: Map<string, string>): Promise<Map<string, string>> => {
  ids ??= await defaultIds(ownerId)
  const live: PartType[] = (await db.table('part_types').toArray()).filter((p) => !p.deletedAt)
  const map = new Map(live.map((p) => [p.name.trim().toLowerCase(), p.id]))
  for (const name of DEFAULT_PART_TYPES) {
    const key = name.toLowerCase()
    if (map.has(key)) continue
    // Deterministic id: devices seeding defaults offline produce identical rows (server conflict is then a no-op).
    map.set(key, (await saveRow<PartType>(db, 'part_types', { id: ids.get(key)!, name, deletedAt: null }, ownerId)).id)
  }
  return map
}

export type RuleInput = TemplateRule & { include: boolean; baselineOn?: string; baselineOdometer?: number }
export type VehicleInput = {
  nickname: string; brand: string; model: string; year: number; variant?: string
  powertrain: Powertrain; bodyType?: BodyType | null; plate?: string; vin?: string; unit: Unit
  startOdometer: number; rules: RuleInput[]; today?: string
}

export const createVehicleWithSchedule = async (db: TalaDb, ownerId: string, input: VehicleInput): Promise<string> => {
  const ids = await defaultIds(ownerId)
  const id = await db.transaction('rw', [db.table('vehicles'), db.table('odometer_readings'), db.table('part_types'), db.table('service_rules'), db.outbox], async () => {
  const partTypes = await ensurePartTypes(db, ownerId, ids)
  const v = await saveRow<Vehicle>(db, 'vehicles', {
    nickname: input.nickname, brand: input.brand, model: input.model, year: input.year,
    variant: input.variant ?? '', powertrain: input.powertrain, bodyType: input.bodyType ?? null, plate: input.plate ?? '', vin: input.vin ?? '', unit: input.unit,
  }, ownerId)
  await saveRow<OdometerReading>(db, 'odometer_readings', {
    vehicleId: v.id, readOn: input.today ?? todayIn(DEFAULT_TZ), valueKm: toKm(input.startOdometer, input.unit),
    source: 'manual', flaggedLower: false,
  }, ownerId)
  for (const r of input.rules.filter((r) => r.include)) {
    await saveRow<ServiceRule>(db, 'service_rules', {
      vehicleId: v.id, partTypeId: partTypes.get(r.partType.toLowerCase())!, name: r.name, kind: r.kind,
      intervalMonths: r.intervalMonths, intervalDistanceKm: r.intervalDistanceKm,
      baselineOn: r.baselineOn || null,
      baselineOdometerKm: r.baselineOdometer == null ? null : toKm(r.baselineOdometer, input.unit),
      active: true,
    }, ownerId)
  }
  return v.id
  })
  requestSync()
  return id
}

export const logMileage = async (
  db: TalaDb, ownerId: string, vehicleId: string, readOn: string, value: number, confirmLower: boolean,
): Promise<{ saved: boolean; needsConfirm: boolean }> => {
  const veh: Vehicle | undefined = await db.table('vehicles').get(vehicleId)
  if (!veh) throw new Error('Vehicle not found')
  const rows: OdometerReading[] = await db.table('odometer_readings').where('vehicleId').equals(vehicleId).toArray()
  const highs = rows.filter((r) => !r.deletedAt && !r.flaggedLower).map((r) => r.valueKm)
  const { km: valueKm, lower } = resolveOdometer(value, veh.unit, highs.length ? Math.max(...highs) : null)
  if (lower && !confirmLower) return { saved: false, needsConfirm: true }
  await saveRow<OdometerReading>(db, 'odometer_readings', { vehicleId, readOn, valueKm, source: 'manual', flaggedLower: lower }, ownerId)
  requestSync()
  return { saved: true, needsConfirm: false }
}

export const deleteReading = async (db: TalaDb, ownerId: string, readingId: string): Promise<void> => {
  await saveRow<OdometerReading>(db, 'odometer_readings', { id: readingId, deletedAt: new Date().toISOString() }, ownerId)
  requestSync()
}

/** A reading flagged lower turned out right (e.g. the higher one was a typo): count it again. */
export const markReadingCorrect = async (db: TalaDb, ownerId: string, readingId: string): Promise<void> => {
  await saveRow<OdometerReading>(db, 'odometer_readings', { id: readingId, flaggedLower: false }, ownerId)
  requestSync()
}
