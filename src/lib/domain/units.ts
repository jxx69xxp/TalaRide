export type Unit = 'km' | 'mi'

const KM_PER_MI = 1.609344

export const toKm = (value: number, unit: Unit): number =>
  Math.round(unit === 'mi' ? value * KM_PER_MI : value)

export const fromKm = (km: number, unit: Unit): number =>
  Math.round(unit === 'mi' ? km / KM_PER_MI : km)

export const formatDistance = (km: number, unit: Unit): string =>
  `${fromKm(km, unit).toLocaleString('en-PH')} ${unit}`

/** Compare in the vehicle's unit (the user typed a rounded value); an unchanged default keeps the exact stored km. */
export const resolveOdometer = (valueInUnit: number, unit: Unit, highKm: number | null): { km: number; lower: boolean } => {
  const high = highKm === null ? null : fromKm(highKm, unit)
  return {
    km: highKm !== null && valueInUnit === high ? highKm : toKm(valueInUnit, unit),
    lower: high !== null && valueInUnit < high,
  }
}
