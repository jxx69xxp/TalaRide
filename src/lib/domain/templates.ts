import type { BodyType, Powertrain } from './types'
export type { Powertrain } from './types'
export type TemplateRule = {
  partType: string
  name: string
  kind: 'replace' | 'inspect'
  intervalMonths: number | null
  intervalDistanceKm: number | null
  optional?: boolean
}

export const DEFAULT_PART_TYPES = [
  'Engine oil & filter', 'Air filter', 'Cabin filter', 'Brake pads', 'Brake fluid', 'Coolant',
  'Spark plugs', 'Fuel filter', 'Tire rotation', 'Transmission fluid', '12V battery',
  'Timing belt', 'Hybrid system coolant', 'HV battery', 'Tires', 'Wipers', 'Bulbs',
  'Drive chain', 'CVT belt & rollers',
]

/** Part types that make no sense on an EV; hidden from Add rule. */
export const ICE_ONLY_PART_TYPES = ['Engine oil & filter', 'Spark plugs', 'Timing belt', 'Fuel filter', 'Air filter', 'Transmission fluid', 'CVT belt & rollers']

/** Part types that only make sense on a motorcycle; hidden from Add rule on cars. */
export const MOTO_ONLY_PART_TYPES = ['Drive chain', 'CVT belt & rollers']

/** Car-only part types, hidden from Add rule on motorcycles. */
export const CAR_ONLY_PART_TYPES = ['Cabin filter', 'Tire rotation', 'Timing belt', 'Hybrid system coolant', 'HV battery', 'Wipers']

const t = (
  partType: string, name: string, kind: 'replace' | 'inspect',
  intervalMonths: number | null, intervalDistanceKm: number | null, optional?: boolean,
): TemplateRule => ({ partType, name, kind, intervalMonths, intervalDistanceKm, ...(optional ? { optional } : {}) })

// Generic starting points, owner edits to match the manual.
const oil = t('Engine oil & filter', 'Change engine oil and filter', 'replace', 6, 5000)
const air = t('Air filter', 'Replace air filter', 'replace', 12, 20000)
const cabin = t('Cabin filter', 'Replace cabin filter', 'replace', 12, 15000)
const brakes = t('Brake pads', 'Inspect brake pads', 'inspect', 12, 20000)
const brakeFluid = t('Brake fluid', 'Replace brake fluid', 'replace', 24, 40000)
const coolant = t('Coolant', 'Replace coolant', 'replace', 48, 80000)
const rotation = t('Tire rotation', 'Rotate tires', 'replace', 6, 10000)
const trans = t('Transmission fluid', 'Replace transmission fluid', 'replace', 48, 60000)
const battery12 = t('12V battery', 'Check 12V battery', 'inspect', 12, null)

const ice = [
  oil, air, cabin, brakes, brakeFluid, coolant, rotation, trans, battery12,
  t('Timing belt', 'Replace timing belt', 'replace', 60, 100000, true),
]
const hybridExtra = t('Hybrid system coolant', 'Check hybrid system and inverter coolant', 'inspect', 24, 40000)

/** Generic motorcycle schedule (owner edits to the manual). CVT is optional: scooters only; chain items are for chain-drive bikes. */
const moto = (p: Powertrain): TemplateRule[] =>
  p === 'ev'
    ? [
      t('Brake pads', 'Inspect brake pads', 'inspect', 6, 5000),
      t('Brake fluid', 'Replace brake fluid', 'replace', 24, null),
      t('Tires', 'Inspect tires', 'inspect', 3, 3000),
      t('12V battery', 'Check 12V battery', 'inspect', 12, null),
    ]
    : [
      t('Engine oil & filter', 'Change engine oil', 'replace', 6, 3000),
      t('Air filter', 'Clean or replace air filter', 'replace', 12, 12000),
      t('Spark plugs', 'Replace spark plug', 'replace', 24, 12000),
      t('Drive chain', 'Clean and lube drive chain', 'replace', 1, 800),
      t('Drive chain', 'Check chain slack', 'inspect', 3, 3000),
      t('CVT belt & rollers', 'Inspect CVT belt and rollers', 'inspect', 12, 10000, true),
      t('Brake pads', 'Inspect brake pads', 'inspect', 6, 5000),
      t('Brake fluid', 'Replace brake fluid', 'replace', 24, null),
      t('Tires', 'Inspect tires', 'inspect', 3, 3000),
      t('12V battery', 'Check 12V battery', 'inspect', 12, null),
    ]

/** Default schedule. bodyType null/undefined = car (existing callers unchanged). */
export const templateFor = (p: Powertrain, bodyType?: BodyType | null): TemplateRule[] =>
  (bodyType === 'motorcycle' ? moto(p) : build(p)).map((r) => ({ ...r }))

const build = (p: Powertrain): TemplateRule[] => {
  if (p === 'ev')
    return [
      cabin, rotation, brakes, brakeFluid,
      t('Coolant', 'Replace battery coolant', 'replace', 48, 80000),
      battery12,
      t('HV battery', 'Check high-voltage battery health', 'inspect', 12, null),
    ]
  const plug = t('Spark plugs', 'Replace spark plugs', 'replace', 60, 80000)
  const fuel = t('Fuel filter', 'Replace fuel filter', 'replace', 24, 40000)
  const set = p === 'diesel' ? [...ice, fuel] : [...ice, plug]
  return p === 'hybrid' || p === 'phev' ? [...set, hybridExtra] : set
}
