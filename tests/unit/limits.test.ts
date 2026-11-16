import { describe, expect, it } from 'vitest'
import { isIntIn, isMoney, MAX_INTERVAL_DISTANCE, MAX_MONEY, MAX_MONTHS, MAX_ODOMETER } from '@/lib/domain/limits'
import { blankItem, validateItem } from '@/features/service/ItemFields'
import { parseInterval } from '@/features/service/schedule'
import { profilePatch } from '@/lib/push/prefs'
import { todayIn } from '@/lib/domain/dates'

describe('input upper bounds', () => {
  it('has the agreed limits', () => {
    expect([MAX_ODOMETER, MAX_MONEY, MAX_MONTHS, MAX_INTERVAL_DISTANCE]).toEqual([2_000_000, 9_999_999_999.99, 600, 1_000_000])
  })
  it('isIntIn accepts whole numbers in range only', () => {
    expect(isIntIn('0', 0, MAX_ODOMETER)).toBe(true)
    expect(isIntIn(' 2000000 ', 0, MAX_ODOMETER)).toBe(true)
    expect(isIntIn('2000001', 0, MAX_ODOMETER)).toBe(false)
    expect(isIntIn('99999999999999999999', 0, MAX_ODOMETER)).toBe(false)
    expect(isIntIn('1.5', 0, 10)).toBe(false)
    expect(isIntIn('0', 1, 10)).toBe(false)
  })
  it('isMoney caps at numeric(12,2)', () => {
    expect(isMoney('9999999999.99')).toBe(true)
    expect(isMoney('10000000000')).toBe(false)
    expect(isMoney('1.234')).toBe(false)
  })
  it('validateItem rejects overflowing cost and warranty', () => {
    const ok = { partTypeId: 'p' }
    expect(validateItem(blankItem({ ...ok, cost: '9999999999.99', warrantyMonths: '600', warrantyDistance: '1000000' }))).toEqual({})
    const e = validateItem(blankItem({ ...ok, cost: '10000000000', warrantyMonths: '601', warrantyDistance: '1000001' }))
    expect(Object.keys(e).sort()).toEqual(['cost', 'warrantyDistance', 'warrantyMonths'])
  })
  it('parseInterval caps months at 600 and distance at 1,000,000', () => {
    expect(parseInterval('600', '1000000').ok).toBe(true)
    const r = parseInterval('601', '1000001')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['distance', 'months'])
  })
  it('profilePatch caps the lead distance', () => {
    expect(() => profilePatch({ notifyEmail: true, leadDays: 7, leadDistance: 1_000_001, defaultUnit: 'km' })).toThrow()
  })
})

describe('todayIn', () => {
  it('falls back to Asia/Manila for an invalid timezone', () => {
    const now = new Date('2026-11-14T16:30:00Z')
    expect(todayIn('Not/AZone', now)).toBe('2026-11-15')
    expect(todayIn('', now)).toBe('2026-11-15')
  })
})
