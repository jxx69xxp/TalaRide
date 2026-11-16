import { describe, expect, it } from 'vitest'
import { computeDue, groupLinkedEvents, lastDone, ruleLabel } from '@/lib/domain/due'

const lead = { days: 7, distanceKm: 500 }
const rule = { intervalMonths: 6, intervalDistanceKm: 5000, baselineOn: null, baselineOdometerKm: null, snoozedUntil: null, active: true }
const ev = (date: string, odometerKm: number, deleted = false) => ({ date, odometerKm, deleted })
const rd = (readOn: string, valueKm: number) => ({ readOn, valueKm, flaggedLower: false, deleted: false })
const june = [ev('2026-06-01', 15000)]
const monthsOnly = { ...rule, intervalDistanceKm: null }
const distOnly = { ...rule, intervalMonths: null }
// project 19,600 km on 2026-11-21 (40 km/day)
const p19600 = [rd('2026-10-27', 18600), rd('2026-11-16', 19400)]
const p20000 = [rd('2026-10-27', 19000), rd('2026-11-16', 19800)]

describe('lastDone', () => {
  it('uses the latest event', () => {
    expect(lastDone(rule, [ev('2026-01-10', 10000), ev('2026-06-01', 15000)])).toEqual({ on: '2026-06-01', odometerKm: 15000 })
  })
  it('falls back to baseline', () => {
    expect(lastDone({ ...rule, baselineOn: '2025-12-01', baselineOdometerKm: 9000 }, [])).toEqual({ on: '2025-12-01', odometerKm: 9000 })
  })
  it('ignores deleted events', () => {
    expect(lastDone(rule, [ev('2026-01-10', 10000), ev('2026-06-01', 15000, true)])).toEqual({ on: '2026-01-10', odometerKm: 10000 })
  })
})

describe('computeDue', () => {
  it('due_soon 5 days before next due date', () => {
    const r = computeDue(monthsOnly, june, [], '2026-11-26', lead)
    expect(r.nextDueDate).toBe('2026-12-01')
    expect(r.status).toBe('due_soon')
  })
  it('overdue on the due date', () => {
    expect(computeDue(monthsOnly, june, [], '2026-12-01', lead).status).toBe('overdue')
  })
  it('due_soon when readings project 19,600 km vs 20,000', () => {
    const r = computeDue(distOnly, june, p19600, '2026-11-21', lead)
    expect(r.estimatedOdometerKm).toBe(19600)
    expect(r.status).toBe('due_soon')
  })
  it('overdue when readings project 20,000 km', () => {
    expect(computeDue(distOnly, june, p20000, '2026-11-21', lead).status).toBe('overdue')
  })
  it('months-only ignores distance', () => {
    const r = computeDue(monthsOnly, june, p20000, '2026-11-21', lead)
    expect(r.nextDueOdometerKm).toBeNull()
    expect(r.status).toBe('ok')
  })
  it('distance-only ignores date', () => {
    const r = computeDue(distOnly, june, [], '2027-06-01', lead)
    expect(r.nextDueDate).toBeNull()
    expect(r.status).toBe('ok')
  })
  it('needs_setup with no events and no baseline', () => {
    expect(computeDue(rule, [], [], '2026-11-21', lead).status).toBe('needs_setup')
  })
  it('inactive', () => {
    expect(computeDue({ ...rule, active: false }, june, [], '2026-12-05', lead).status).toBe('inactive')
  })
  it('snoozed when otherwise overdue and snooze is in the future', () => {
    expect(computeDue({ ...monthsOnly, snoozedUntil: '2026-12-10' }, june, [], '2026-12-05', lead).status).toBe('snoozed')
  })
  it('newer linked event resets cycle so rule is ok, not snoozed', () => {
    const events = [ev('2026-06-01', 15000), ev('2026-12-03', 20000)]
    expect(computeDue({ ...rule, snoozedUntil: '2026-12-10' }, events, [], '2026-12-05', lead).status).toBe('ok')
  })
  it('snoozedUntil <= today gives normal status', () => {
    expect(computeDue({ ...monthsOnly, snoozedUntil: '2026-12-05' }, june, [], '2026-12-05', lead).status).toBe('overdue')
  })
  it('uses last-done odometer when there are no readings', () => {
    const r = computeDue(distOnly, [ev('2026-06-01', 15000)], [], '2026-11-21', lead)
    expect(r.estimatedOdometerKm).toBeNull()
    expect(r.status).toBe('ok')
  })
  it('falls back to baseline when all linked events are deleted', () => {
    const r = { ...rule, baselineOn: '2025-12-01', baselineOdometerKm: 9000 }
    expect(lastDone(r, [ev('2026-06-01', 15000, true)])).toEqual({ on: '2025-12-01', odometerKm: 9000 })
  })
  it('snooze masks due_soon', () => {
    expect(computeDue({ ...monthsOnly, snoozedUntil: '2026-12-10' }, june, [], '2026-11-26', lead).status).toBe('snoozed')
  })
  it('needs_setup and inactive are never snoozed', () => {
    expect(computeDue({ ...rule, snoozedUntil: '2026-12-10' }, [], [], '2026-12-05', lead).status).toBe('needs_setup')
    expect(computeDue({ ...rule, active: false, snoozedUntil: '2026-12-10' }, june, [], '2026-12-05', lead).status).toBe('inactive')
  })
  it('due_soon exactly 7 days before due date', () => {
    expect(computeDue(monthsOnly, june, [], '2026-11-24', lead).status).toBe('due_soon')
    expect(computeDue(monthsOnly, june, [], '2026-11-23', lead).status).toBe('ok')
  })
  it('due_soon exactly 500 km before due odometer', () => {
    const r = computeDue(distOnly, june, [rd('2026-10-27', 18500), rd('2026-11-16', 19300)], '2026-11-21', lead)
    expect(r.estimatedOdometerKm).toBe(19500)
    expect(r.status).toBe('due_soon')
  })
})

describe('groupLinkedEvents', () => {
  const evs = [
    { id: 'e1', date: '2026-06-01', odometerKm: 15000, deleted: false },
    { id: 'e2', date: '2026-08-01', odometerKm: 17000, deleted: true },
    { id: 'e3', date: '2026-09-01', odometerKm: 18000, deleted: false },
  ]
  it('one entry per (rule, event); deleted when event deleted or every linked item deleted', () => {
    const m = groupLinkedEvents(
      [
        { eventId: 'e1', ruleId: 'r1', deleted: false },
        { eventId: 'e1', ruleId: 'r1', deleted: true }, // mixed: still live
        { eventId: 'e2', ruleId: 'r1', deleted: false }, // event deleted
        { eventId: 'e3', ruleId: 'r1', deleted: true }, // all items deleted
        { eventId: 'e3', ruleId: 'r2', deleted: false },
        { eventId: 'gone', ruleId: 'r2', deleted: false }, // missing event skipped
        { eventId: 'e1', ruleId: null, deleted: false }, // unlinked item ignored
      ],
      evs,
    )
    expect(m.get('r1')).toEqual([
      { date: '2026-06-01', odometerKm: 15000, deleted: false },
      { date: '2026-08-01', odometerKm: 17000, deleted: true },
      { date: '2026-09-01', odometerKm: 18000, deleted: true },
    ])
    expect(m.get('r2')).toEqual([{ date: '2026-09-01', odometerKm: 18000, deleted: false }])
    expect([...m.keys()].sort()).toEqual(['r1', 'r2'])
  })
})

describe('ruleLabel', () => {
  it('prefixes inspect rules once', () => {
    expect(ruleLabel({ name: 'brake pads', kind: 'inspect' })).toBe('Inspect brake pads')
    expect(ruleLabel({ name: 'Inspect tires', kind: 'inspect' })).toBe('Inspect tires')
    expect(ruleLabel({ name: 'Check 12V battery', kind: 'inspect' })).toBe('Check 12V battery')
    expect(ruleLabel({ name: 'Replace engine oil', kind: 'replace' })).toBe('Replace engine oil')
  })
})
