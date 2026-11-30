import type { Unit } from './units'

export type Powertrain = 'gas' | 'diesel' | 'hybrid' | 'phev' | 'ev'
/** null/undefined = car. */
export type BodyType = 'car' | 'suv' | 'pickup' | 'motorcycle'

/** Columns shared by every synced row. */
export interface SyncedRow {
  id: string
  ownerId: string
  createdAt: string
  updatedAt: string
  version: number
  deletedAt: string | null
  lastOpId: string | null
}

/** id = auth user id. */
export interface Profile extends SyncedRow {
  email: string
  timezone: string
  currency: string
  defaultUnit: Unit
  notifyEmail: boolean
  leadDays: number
  leadDistanceKm: number
}

export interface Vehicle extends SyncedRow {
  nickname: string
  brand: string
  model: string
  year: number | null
  variant: string
  powertrain: Powertrain
  bodyType?: BodyType | null
  plate: string
  vin: string
  unit: Unit
}

export interface OdometerReading extends SyncedRow {
  vehicleId: string
  readOn: string
  valueKm: number
  source: 'manual' | 'service'
  flaggedLower: boolean
}

export interface PartType extends SyncedRow {
  name: string
}

export interface ServiceRule extends SyncedRow {
  vehicleId: string
  partTypeId: string
  name: string
  kind: 'replace' | 'inspect'
  intervalMonths?: number | null
  intervalDistanceKm?: number | null
  baselineOn?: string | null
  baselineOdometerKm?: number | null
  snoozedUntil?: string | null
  active: boolean
}

export interface ServiceEvent extends SyncedRow {
  vehicleId: string
  date: string
  odometerKm: number
  category: 'maintenance' | 'repair'
  shopId?: string | null
  laborCost: number
  partsCost: number
  total: number
  notes: string
}

export type PartCondition = 'oem' | 'aftermarket' | 'used' | 'refurbished'

export interface ServiceItem extends SyncedRow {
  eventId: string
  partTypeId: string
  ruleId?: string | null
  description: string
  partReplaced: boolean
  partBrand: string
  partNumber: string
  partCondition: PartCondition | null
  cost: number
  warrantyMonths?: number | null
  warrantyDistanceKm?: number | null
}

export interface Shop extends SyncedRow {
  name: string
  phone: string
  messengerUrl: string
  address: string
  lat: number | null
  lng: number | null
  googlePlaceId?: string | null
  notes: string
}

/** One BLOWBAGETS walk-around; items maps a BLOWBAGETS key to checked. */
export interface PreTripCheck extends SyncedRow {
  vehicleId: string
  checkedOn: string
  items: Record<string, boolean>
  notes: string
}

export interface Attachment extends SyncedRow {
  parentType: 'vehicle' | 'service_event' | 'service_item'
  parentId: string
  storagePath: string
  mime: string
  sizeBytes: number
}
