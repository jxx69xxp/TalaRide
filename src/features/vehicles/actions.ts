import { DEFAULT_PART_TYPES, type TemplateRule, type Powertrain } from '@/lib/domain/templates'
import { toKm, type Unit } from '@/lib/domain/units'
import { todayIn } from '@/lib/domain/dates'
import type { OdometerReading, PartType, ServiceRule, Vehicle } from '@/lib/domain/types'
import { saveRow, type TalaDb } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'

export const DEFAULT_TZ = 'Asia/Manila'

/** Lower-cased name -> id. Reuses live local rows case-insensitively (the server rejects duplicates), creates missing defaults. */
export const ensurePartTypes = async (db: TalaDb, ownerId: string): Promise<Map<string, string>> => {
  const live: PartType[] = (await db.table('part_types').toArray()).filter((p) => !p.deletedAt)
  const map = new Map(live.map((p) => [p.name.trim().toLowerCase(), p.id]))
  for (const name of DEFAULT_PART_TYPES) {
    const key = name.toLowerCase()
    if (map.has(key)) continue
    map.set(key, (await saveRow<PartType>(db, 'part_types', { name }, ownerId)).id)
  }
  return map
}

export type RuleInput = TemplateRule & { include: boolean; baselineOn?: string; baselineOdometer?: number }
export type VehicleInput = {
  nickname: string; brand: string; model: string; year: number; variant?: string
  powertrain: Powertrain; plate?: string; vin?: string; unit: Unit
  startOdometer: number; rules: RuleInput[]; today?: string
}

export const createVehicleWithSchedule = async (db: TalaDb, ownerId: string, input: VehicleInput): Promise<string> => {
  const partTypes = await ensurePartTypes(db, ownerId)
  const v = await saveRow<Vehicle>(db, 'vehicles', {
    nickname: input.nickname, brand: input.brand, model: input.model, year: input.year,
    variant: input.variant ?? '', powertrain: input.powertrain, plate: input.plate ?? '', vin: input.vin ?? '', unit: input.unit,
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
  requestSync()
  return v.id
}

export const logMileage = async (
  db: TalaDb, ownerId: string, vehicleId: string, readOn: string, value: number, confirmLower: boolean,
): Promise<{ saved: boolean; needsConfirm: boolean }> => {
  const veh: Vehicle | undefined = await db.table('vehicles').get(vehicleId)
  if (!veh) throw new Error('Vehicle not found')
  const valueKm = toKm(value, veh.unit)
  const rows: OdometerReading[] = await db.table('odometer_readings').where('vehicleId').equals(vehicleId).toArray()
  const high = Math.max(0, ...rows.filter((r) => !r.deletedAt && !r.flaggedLower).map((r) => r.valueKm))
  const lower = valueKm < high
  if (lower && !confirmLower) return { saved: false, needsConfirm: true }
  await saveRow<OdometerReading>(db, 'odometer_readings', { vehicleId, readOn, valueKm, source: 'manual', flaggedLower: lower }, ownerId)
  requestSync()
  return { saved: true, needsConfirm: false }
}
