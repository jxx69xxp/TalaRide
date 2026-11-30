import { describe, expect, it } from 'vitest'
import { csvCell, historyCsv } from '@/features/service/csv'
import { categoryOfPart } from '@/features/service/queries'
import type { HistoryRow } from '@/features/service/queries'

const row = (date: string, notes: string): HistoryRow => ({
  shopName: 'Rapide, C5',
  event: { id: date, date, odometerKm: 10000, category: 'maintenance', laborCost: 500, partsCost: 1000, total: 1500, notes, vehicleId: 'v' } as HistoryRow['event'],
  items: [{ id: 'i' + date, eventId: date, partTypeId: 'oil', description: 'Oil "5W-30"', partBrand: 'Shell', partNumber: '=1+1',
    partCondition: 'oem', cost: 1000, partReplaced: true } as HistoryRow['items'][number]],
})

describe('csv', () => {
  it('quotes commas, quotes and newlines; neutralises formulas; keeps numbers', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('  =1+1')).toBe("'  =1+1")
    expect(csvCell('\t@x')).toBe("'\t@x")
    expect(csvCell('\r=1')).toBe("\"'\r=1\"")
    expect(csvCell(-400)).toBe('-400')
    expect(csvCell(null)).toBe('')
  })
  it('one line per item, oldest first, odometer in the vehicle unit', () => {
    const out = historyCsv([row('2026-02-01', 'second'), row('2026-01-01', 'first')], new Map([['oil', 'Engine oil & filter']]), 'mi')
    const lines = out.trimEnd().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toBe(`2026-01-01,6214,mi,maintenance,"Rapide, C5","Oil ""5W-30""",Engine oil & filter,Shell,'=1+1,oem,1000,500,1500,first`)
    expect(lines[2].startsWith('2026-02-01')).toBe(true)
  })
  it('maps default part names to categories, the rest to other', () => {
    expect(categoryOfPart('Brake pads')).toBe('brakes')
    expect(categoryOfPart('12V battery')).toBe('electrical')
    expect(categoryOfPart('Mud flaps')).toBe('other')
  })
})
