import { fromKm, type Unit } from '@/lib/domain/units'
import type { HistoryRow } from './queries'

const HEADER = ['Date', 'Odometer', 'Unit', 'Category', 'Shop', 'Item', 'Part type', 'Brand', 'Part number', 'Condition',
  'Item cost', 'Labor', 'Event total', 'Notes']

/** RFC 4180 cell: quote when it holds a comma, quote, or line break; double inner quotes. Leading (after whitespace) = + - @, or a leading tab/CR, are prefixed
 *  with ' so a spreadsheet never runs a cell as a formula. */
export const csvCell = (v: unknown): string => {
  let s = v == null ? '' : String(v)
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** One line per service item (event fields repeat on each of its items), oldest first. */
export const historyCsv = (rows: HistoryRow[], partNames: Map<string, string>, unit: Unit): string => {
  const lines = [HEADER]
  for (const { event: e, items, shopName } of [...rows].reverse()) {
    for (const i of items) {
      lines.push([e.date, fromKm(e.odometerKm, unit), unit, e.category, shopName ?? '', i.description,
        partNames.get(i.partTypeId) ?? '', i.partBrand, i.partNumber, i.partCondition ?? '', i.cost, e.laborCost, e.total, e.notes]
        .map(csvCell) as string[])
    }
  }
  return lines.map((l) => l.join(',')).join('\r\n') + '\r\n'
}
