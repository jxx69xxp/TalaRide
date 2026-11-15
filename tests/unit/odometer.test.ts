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
  it('never falls below the latest usable reading', () => {
    expect(estimateOdometer([r('2026-10-16', 11000), r('2026-11-05', 10000)], '2026-11-15')).toEqual({ valueKm: 10000, projected: true })
  })
  it('same-date ties do not depend on input order', () => {
    const a = r('2026-11-05', 10900)
    const b = r('2026-11-05', 11000)
    const c = r('2026-10-16', 10000)
    const x = estimateOdometer([c, a, b], '2026-11-15')
    expect(x).toEqual({ valueKm: 11500, projected: true })
    expect(estimateOdometer([c, b, a], '2026-11-15')).toEqual(x)
  })
  it('ignores deleted readings', () => {
    const del = { ...r('2026-11-10', 99999), deleted: true }
    expect(estimateOdometer([r('2026-10-16', 10000), r('2026-11-05', 11000), del], '2026-11-15')).toEqual({ valueKm: 11500, projected: true })
  })
})
