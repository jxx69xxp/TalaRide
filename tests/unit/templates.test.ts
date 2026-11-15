import { describe, expect, it } from 'vitest'
import { DEFAULT_PART_TYPES, templateFor, type Powertrain } from '@/lib/domain/templates'

describe('templateFor', () => {
  it('ev has no oil/spark/timing items', () => {
    expect(templateFor('ev').some((t) => /oil|spark|timing/i.test(t.name))).toBe(false)
  })
  it('gas has engine oil', () => {
    expect(templateFor('gas').some((t) => t.partType === 'Engine oil & filter')).toBe(true)
  })
  it('diesel has no spark plugs but has fuel filter', () => {
    expect(templateFor('diesel').some((t) => t.partType === 'Spark plugs')).toBe(false)
    expect(templateFor('diesel').some((t) => t.partType === 'Fuel filter')).toBe(true)
  })
  it('hybrid has inverter coolant check', () => {
    expect(templateFor('hybrid').some((t) => /inverter/i.test(t.name))).toBe(true)
  })
  it('brake pads is inspect', () => {
    expect(templateFor('gas').find((t) => t.partType === 'Brake pads')!.kind).toBe('inspect')
  })
  it('timing belt is optional', () => {
    expect(templateFor('gas').find((t) => t.partType === 'Timing belt')!.optional).toBe(true)
  })
  it('all part types are default part types', () => {
    for (const p of ['gas', 'diesel', 'hybrid', 'phev', 'ev'] as Powertrain[])
      expect(templateFor(p).every((t) => DEFAULT_PART_TYPES.includes(t.partType))).toBe(true)
  })
  it('returns fresh objects each call', () => {
    const before = templateFor('gas')[0].name
    templateFor('gas')[0].name = 'mutated'
    expect(templateFor('gas')[0].name).toBe(before)
  })
})
