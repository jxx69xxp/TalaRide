import type { PreTripCheck } from '@/lib/domain/types'
import { todayIn } from '@/lib/domain/dates'
import { saveRow, softDelete, type TalaDb } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'
import { DEFAULT_TZ } from '@/features/vehicles/actions'

/** Philippine pre-trip walk-around, in acronym order. */
export const BLOWBAGETS = [
  { key: 'battery', label: 'Battery', check: 'Terminals clean and tight, no corrosion' },
  { key: 'lights', label: 'Lights', check: 'Headlights, signals, brake and hazard lights work' },
  { key: 'oil', label: 'Oil', check: 'Engine oil between the dipstick marks' },
  { key: 'water', label: 'Water', check: 'Coolant and windshield washer topped up' },
  { key: 'brakes', label: 'Brakes', check: 'Pedal firm, brake fluid at the mark' },
  { key: 'air', label: 'Air', check: 'Tire pressure (cold) and spare' },
  { key: 'gas', label: 'Gas', check: 'Enough fuel or charge for the trip' },
  { key: 'engine', label: 'Engine', check: 'Starts clean, no warning lights or odd noises' },
  { key: 'tires', label: 'Tires', check: 'Tread depth, no cuts or bulges' },
  { key: 'self', label: 'Self', check: 'Rested, license and registration with you' },
] as const

export type ChecklistKey = (typeof BLOWBAGETS)[number]['key']

export type CheckInput = { id?: string; vehicleId: string; checkedOn?: string; items: Partial<Record<ChecklistKey, boolean>>; notes?: string }

/** Create, or update when `id` is given. Unknown item keys are dropped. */
export const saveCheck = async (db: TalaDb, ownerId: string, input: CheckInput): Promise<PreTripCheck> => {
  const items = Object.fromEntries(BLOWBAGETS.map(({ key }) => [key, !!input.items[key]]))
  const row = await saveRow<PreTripCheck>(db, 'pre_trip_checks', {
    ...(input.id ? { id: input.id } : {}),
    vehicleId: input.vehicleId, checkedOn: input.checkedOn ?? todayIn(DEFAULT_TZ), items, notes: input.notes ?? '',
  }, ownerId)
  requestSync()
  return row
}

export const deleteCheck = async (db: TalaDb, id: string): Promise<void> => {
  await softDelete(db, 'pre_trip_checks', id)
  requestSync()
}

/** Live checks for a vehicle, newest first (by date, then last edit). */
export const checksFor = async (db: TalaDb, vehicleId: string): Promise<PreTripCheck[]> =>
  ((await db.table('pre_trip_checks').where('vehicleId').equals(vehicleId).toArray()) as PreTripCheck[])
    .filter((c) => !c.deletedAt)
    .sort((a, b) => b.checkedOn.localeCompare(a.checkedOn) || b.updatedAt.localeCompare(a.updatedAt))

export const latestCheck = async (db: TalaDb, vehicleId: string): Promise<PreTripCheck | undefined> => (await checksFor(db, vehicleId))[0]

/** Items that passed, out of BLOWBAGETS.length. */
export const passedCount = (c: Pick<PreTripCheck, 'items'>): number => BLOWBAGETS.filter(({ key }) => c.items[key]).length
