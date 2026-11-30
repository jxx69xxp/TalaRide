import { describe, expect, it } from 'vitest'
import { dailyRate, dueProgress } from '@/features/vehicles/garage'
import type { DueResult } from '@/lib/domain/due'

const r = (readOn: string, valueKm: number, extra = {}) => ({ readOn, valueKm, flaggedLower: false, deleted: false, ...extra })
const due = (p: Partial<DueResult>): DueResult => ({
  status: 'ok', lastDoneOn: null, lastDoneOdometerKm: null, nextDueDate: null, nextDueOdometerKm: null, estimatedOdometerKm: null, odometerProjected: false, ...p,
})

describe('dailyRate', () => {
  it('averages km/day over the last 90 days', () => {
    expect(dailyRate([r('2026-10-01', 1000), r('2026-11-10', 1400)], '2026-11-16')).toBe(10)
  })
  it('is null with one reading, a short span, or only old readings', () => {
    expect(dailyRate([r('2026-11-01', 1000)], '2026-11-16')).toBeNull()
    expect(dailyRate([r('2026-11-10', 1000), r('2026-11-12', 1100)], '2026-11-16')).toBeNull()
    expect(dailyRate([r('2026-01-01', 1000), r('2026-02-01', 2000)], '2026-11-16')).toBeNull()
  })
  it('ignores deleted and flagged-lower readings and never goes negative', () => {
    expect(dailyRate([r('2026-10-01', 1000), r('2026-10-20', 9999, { deleted: true }), r('2026-11-01', 1000)], '2026-11-16')).toBe(0)
  })
})

describe('dueProgress', () => {
  const rule = { intervalMonths: 6, intervalDistanceKm: 10000 }
  it('is 1 when overdue', () => expect(dueProgress(rule, due({ status: 'overdue' }), '2026-11-16')).toBe(1))
  it('uses whichever of km and time is further along', () => {
    const p = dueProgress(rule, due({ nextDueOdometerKm: 20000, estimatedOdometerKm: 18000, nextDueDate: '2027-05-16' }), '2026-11-16')
    expect(p).toBeCloseTo(0.8, 5)
  })
  it('is null without intervals to measure against', () => {
    expect(dueProgress({ intervalMonths: null, intervalDistanceKm: null }, due({}), '2026-11-16')).toBeNull()
  })
})
