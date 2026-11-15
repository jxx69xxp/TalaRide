import { describe, it, expect } from 'vitest'
import { toKm, fromKm, formatDistance } from '@/lib/domain/units'

describe('units', () => {
  it('converts and formats', () => {
    expect(toKm(100, 'mi')).toBe(161)
    expect(toKm(100, 'km')).toBe(100)
    expect(fromKm(161, 'mi')).toBe(100)
    expect(formatDistance(12345, 'km')).toBe('12,345 km')
    expect(formatDistance(16093, 'mi')).toBe('10,000 mi')
  })
})
