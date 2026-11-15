import { describe, expect, it } from 'vitest'
import { addMonths, daysBetween, isoWeek, todayIn } from '@/lib/domain/dates'

describe('dates', () => {
  it('todayIn uses owner timezone', () => {
    expect(todayIn('Asia/Manila', new Date('2026-11-15T00:00:00Z'))).toBe('2026-11-15')
    expect(todayIn('Asia/Manila', new Date('2026-11-14T16:30:00Z'))).toBe('2026-11-15')
  })
  it('addMonths clamps to month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-03-15', 6)).toBe('2026-09-15')
  })
  it('daysBetween returns b - a', () => {
    expect(daysBetween('2026-11-01', '2026-11-15')).toBe(14)
  })
  it('isoWeek formats year-week', () => {
    expect(isoWeek('2026-11-15')).toBe('2026-W46')
  })
  it('handles edge cases', () => {
    expect(isoWeek('2027-01-01')).toBe('2026-W53')
    expect(isoWeek('2024-12-30')).toBe('2025-W01')
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28')
    expect(todayIn('America/Los_Angeles', new Date('2026-11-15T05:00:00Z'))).toBe('2026-11-14')
  })
})
