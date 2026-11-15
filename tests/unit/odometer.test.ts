import { describe, expect, it } from 'vitest'
import { estimateOdometer } from '@/lib/domain/odometer'

const r = (readOn: string, valueKm: number, flaggedLower = false) => ({ readOn, valueKm, flaggedLower, deleted: false })

describe('estimateOdometer', () => {
  it('projects from rate', () => {
    expect(estimateOdometer([r('2026-10-16', 10000), r('2026-11-05', 11000)], '2026-11-15')).toEqual({ valueKm: 11500, projected: true })
  })
  it('returns latest when under 2 readings', () => {
    expect(estimateOdometer([r('2026-11-10', 11000)], '2026-11-15')).toEqual({ valueKm: 11000, projected: false })
  })
  it('returns latest when span under 7 days', () => {
    expect(estimateOdometer([r('2026-11-10', 10900), r('2026-11-12', 11000)], '2026-11-15')).toEqual({ valueKm: 11000, projected: false })
  })
  it('ignores readings older than 90 days for the rate', () => {
    expect(estimateOdometer([r('2026-01-01', 1000), r('2026-11-05', 11000)], '2026-11-15')).toEqual({ valueKm: 11000, projected: false })
  })
  it('flagged lower readings are excluded from the estimate', () => {
    expect(estimateOdometer([r('2026-10-16', 10000), r('2026-11-05', 11000), r('2026-11-10', 9000, true)], '2026-11-15')).toEqual({ valueKm: 11500, projected: true })
  })
  it('returns null when no readings', () => {
    expect(estimateOdometer([], '2026-11-15')).toEqual({ valueKm: null, projected: false })
  })
})
