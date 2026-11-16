// Upper bounds on typed numbers, so a value the server column can't hold is caught in the form
// instead of being parked as a sync rejection.
export const MAX_ODOMETER = 2_000_000 // in the vehicle's unit
export const MAX_MONEY = 9_999_999_999.99 // numeric(12,2)
export const MAX_MONTHS = 600
export const MAX_INTERVAL_DISTANCE = 1_000_000

const INT = /^\d+$/
const MONEY = /^\d+(\.\d{1,2})?$/

/** Whole number from min to max (input trimmed). */
export const isIntIn = (s: string, min: number, max: number): boolean => INT.test(s.trim()) && +s >= min && +s <= max
/** Amount of 0 or more with up to 2 decimals, at most MAX_MONEY. */
export const isMoney = (s: string): boolean => MONEY.test(s.trim()) && +s <= MAX_MONEY
