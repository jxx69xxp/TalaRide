import { describe, it, expect } from 'vitest'
import { toKm, fromKm, formatDistance, resolveOdometer } from '@/lib/domain/units'

describe('units', () => {
  it('converts and formats', () => {
    expect(toKm(100, 'mi')).toBe(161)
    expect(toKm(100, 'km')).toBe(100)
    expect(fromKm(161, 'mi')).toBe(100)
    expect(formatDistance(12345, 'km')).toBe('12,345 km')
    expect(formatDistance(16093, 'mi')).toBe('10,000 mi')
  })
})

describe('resolveOdometer', () => {
  it('does not flag the unit-rounded default as lower', () => {
    expect(resolveOdometer(3107, 'mi', 5001)).toEqual({ km: 5001, lower: false })
    expect(resolveOdometer(3106, 'mi', 5001)).toMatchObject({ lower: true })
    expect(resolveOdometer(5000, 'km', 5000)).toEqual({ km: 5000, lower: false })
    expect(resolveOdometer(100, 'mi', null)).toEqual({ km: 161, lower: false })
  })
})
