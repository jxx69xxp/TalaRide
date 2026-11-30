import { daysBetween } from '@/lib/domain/dates'
import { computeDue, type DueResult, type LinkedEvent } from '@/lib/domain/due'
import type { Reading } from '@/lib/domain/odometer'
import { estimateOdometer } from '@/lib/domain/odometer'
import type { OdometerReading, PartType, ServiceEvent, ServiceItem, ServiceRule, Shop } from '@/lib/domain/types'
import type { TalaDb } from '@/lib/local/db'
import { saveRow } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'

export type HistoryRow = { event: ServiceEvent; items: ServiceItem[]; shopName: string | null }
export type HistoryFilter = {
  vehicleId?: string; partTypeId?: string; shopId?: string; category?: 'maintenance' | 'repair'; limit: number; before?: string
}

/** Events sort by (date, id) descending; the cursor is the last row's key. */
export const cursorOf = (e: ServiceEvent): string => `${e.date}|${e.id}`
const key = (e: ServiceEvent) => cursorOf(e)

// ponytail: loads every event then filters in memory; fine for one owner's lifetime of records, index it if that stops being true.
export const historyFor = async (db: TalaDb, f: HistoryFilter): Promise<HistoryRow[]> => {
  const events = ((await db.table('service_events').toArray()) as ServiceEvent[])
    .filter((e) => !e.deletedAt && (!f.vehicleId || e.vehicleId === f.vehicleId) && (!f.shopId || e.shopId === f.shopId)
      && (!f.category || e.category === f.category) && (!f.before || key(e) < f.before))
    .sort((a, b) => key(b).localeCompare(key(a)))
  const shops = new Map(((await db.table('shops').toArray()) as Shop[]).map((s) => [s.id, s.name]))
  const out: HistoryRow[] = []
  for (const event of events) {
    if (out.length >= f.limit) break
    const items = ((await db.table('service_items').where('eventId').equals(event.id).toArray()) as ServiceItem[]).filter((i) => !i.deletedAt)
    if (f.partTypeId && !items.some((i) => i.partTypeId === f.partTypeId)) continue
    out.push({ event, items, shopName: (event.shopId && shops.get(event.shopId)) || null })
  }
  return out
}

export const partsSummary = async (db: TalaDb, vehicleId: string) => {
  const names = new Map(((await db.table('part_types').toArray()) as PartType[]).map((p) => [p.id, p.name]))
  const shops = new Map(((await db.table('shops').toArray()) as Shop[]).map((s) => [s.id, s.name]))
  const events = ((await db.table('service_events').where('vehicleId').equals(vehicleId).toArray()) as ServiceEvent[]).filter((e) => !e.deletedAt)
  const best = new Map<string, { ev: ServiceEvent; it: ServiceItem }>()
  for (const ev of events) {
    for (const it of (await db.table('service_items').where('eventId').equals(ev.id).toArray()) as ServiceItem[]) {
      if (it.deletedAt) continue
      const cur = best.get(it.partTypeId)
      if (!cur || ev.date > cur.ev.date || (ev.date === cur.ev.date && ev.odometerKm > cur.ev.odometerKm)) best.set(it.partTypeId, { ev, it })
    }
  }
  return [...best].map(([partTypeId, { ev, it }]) => ({
    partTypeId, partTypeName: names.get(partTypeId) ?? 'Unknown', lastDate: ev.date, lastOdometerKm: ev.odometerKm,
    shopName: (ev.shopId && shops.get(ev.shopId)) || null, cost: it.cost,
  })).sort((a, b) => a.partTypeName.localeCompare(b.partTypeName))
}

export type RuleDue = { rule: ServiceRule; due: DueResult }
type Lead = { days: number; distanceKm: number }

/** Live rules of a vehicle with their due status, in name order. Loads items/events once and groups in memory. */
export const ruleDues = async (db: TalaDb, vehicleId: string, today: string, lead: Lead): Promise<RuleDue[]> => {
  const rules = ((await db.table('service_rules').where('vehicleId').equals(vehicleId).toArray()) as ServiceRule[])
    .filter((r) => !r.deletedAt).sort((a, b) => a.name.localeCompare(b.name))
  const items = (await db.table('service_items').where('ruleId').anyOf(rules.map((r) => r.id)).toArray()) as ServiceItem[]
  const events = new Map<string, ServiceEvent>()
  for (const ev of (await db.table('service_events').bulkGet([...new Set(items.map((i) => i.eventId))])) as (ServiceEvent | undefined)[]) if (ev) events.set(ev.id, ev)
  // Same shape as linkedEventsFor: one entry per (rule, event); deleted if the event or all its items are.
  const byRule = new Map<string, Map<string, ServiceItem[]>>()
  for (const it of items) {
    const m = byRule.get(it.ruleId!) ?? new Map<string, ServiceItem[]>()
    m.set(it.eventId, [...(m.get(it.eventId) ?? []), it])
    byRule.set(it.ruleId!, m)
  }
  const readings = await readingsOf(db, vehicleId)
  return rules.map((rule) => {
    const linked: LinkedEvent[] = []
    for (const [eventId, its] of byRule.get(rule.id) ?? []) {
      const ev = events.get(eventId)
      if (ev) linked.push({ date: ev.date, odometerKm: ev.odometerKm, deleted: !!ev.deletedAt || its.every((i) => !!i.deletedAt) })
    }
    return { rule, due: computeDue({
      intervalMonths: rule.intervalMonths ?? null, intervalDistanceKm: rule.intervalDistanceKm ?? null,
      baselineOn: rule.baselineOn ?? null, baselineOdometerKm: rule.baselineOdometerKm ?? null,
      snoozedUntil: rule.snoozedUntil ?? null, active: rule.active,
    }, linked, readings, today, lead) }
  })
}

const readingsOf = async (db: TalaDb, vehicleId: string): Promise<Reading[]> =>
  ((await db.table('odometer_readings').where('vehicleId').equals(vehicleId).toArray()) as OdometerReading[])
    .map((r) => ({ readOn: r.readOn, valueKm: r.valueKm, flaggedLower: r.flaggedLower, deleted: !!r.deletedAt }))

/**
 * Single comparable number per rule. Overdue: how far past due, in lead-sized steps (higher = worse).
 * Due soon: how close, in lead-sized steps (lower = sooner). A missing dimension is ignored.
 */
export const urgency = (due: DueResult, today: string, lead: Lead): number => {
  const odo = due.estimatedOdometerKm ?? due.lastDoneOdometerKm
  const days = due.nextDueDate ? daysBetween(today, due.nextDueDate) : null // negative when overdue
  const km = due.nextDueOdometerKm != null && odo != null ? due.nextDueOdometerKm - odo : null
  const ld = Math.max(1, lead.days), lk = Math.max(1, lead.distanceKm)
  if (due.status === 'overdue') return Math.max(days != null ? -days / ld : -Infinity, km != null ? -km / lk : -Infinity)
  return Math.min(days != null ? days / ld : Infinity, km != null ? km / lk : Infinity)
}

export const dashboardData = async (db: TalaDb, vehicleId: string, today: string, lead: Lead) => {
  const dues = await ruleDues(db, vehicleId, today, lead)
  const readings = (await readingsOf(db, vehicleId)).filter((r) => !r.deleted && !r.flaggedLower)
    .sort((a, b) => b.readOn.localeCompare(a.readOn) || b.valueKm - a.valueKm)
  const of = (s: string) => dues.filter((d) => d.due.status === s)
  const u = (d: RuleDue) => urgency(d.due, today, lead)
  return {
    overdue: of('overdue').sort((a, b) => u(b) - u(a)), dueSoon: of('due_soon').sort((a, b) => u(a) - u(b)), needsSetup: of('needs_setup'),
    latestReading: readings[0] ?? null,
    estimate: estimateOdometer(readings, today),
    recent: await historyFor(db, { vehicleId, limit: 5 }),
  }
}

export const snoozeRule = async (db: TalaDb, ownerId: string, ruleId: string, until: string): Promise<void> => {
  await saveRow<ServiceRule>(db, 'service_rules', { id: ruleId, snoozedUntil: until }, ownerId)
  requestSync()
}

export type PartCategory = 'brakes' | 'fluids' | 'electrical' | 'tires' | 'other'
export const PART_CATEGORIES: [PartCategory, string][] = [
  ['brakes', 'Brakes'], ['fluids', 'Fluids & Filters'], ['electrical', 'Electrical'], ['tires', 'Tires'], ['other', 'Other'],
]
const CATEGORY_OF: Record<string, PartCategory> = {
  'brake pads': 'brakes', 'brake fluid': 'brakes',
  'engine oil & filter': 'fluids', 'air filter': 'fluids', 'cabin filter': 'fluids', coolant: 'fluids', 'fuel filter': 'fluids',
  'transmission fluid': 'fluids', 'hybrid system coolant': 'fluids',
  '12v battery': 'electrical', 'spark plugs': 'electrical', 'hv battery': 'electrical', bulbs: 'electrical',
  tires: 'tires', 'tire rotation': 'tires',
}
/** Category of a part type by its (default) name; anything else, including owner-made types, is Other. */
export const categoryOfPart = (name: string): PartCategory => CATEGORY_OF[name.trim().toLowerCase()] ?? 'other'

export type PartReplacement = { event: ServiceEvent; item: ServiceItem; shopName: string | null }
export type PartHistory = { partTypeId: string; name: string; category: PartCategory; entries: PartReplacement[] }

/** Every live item of a vehicle grouped by part type, newest first within each part; parts sorted by name. */
export const partHistories = async (db: TalaDb, vehicleId: string): Promise<PartHistory[]> => {
  const names = new Map(((await db.table('part_types').toArray()) as PartType[]).map((p) => [p.id, p.name]))
  const rows = await historyFor(db, { vehicleId, limit: Infinity })
  const by = new Map<string, PartReplacement[]>()
  for (const { event, items, shopName } of rows) {
    for (const item of items) by.set(item.partTypeId, [...(by.get(item.partTypeId) ?? []), { event, item, shopName }])
  }
  return [...by].map(([partTypeId, entries]) => {
    const name = names.get(partTypeId) ?? 'Unknown part'
    entries.sort((a, b) => b.event.date.localeCompare(a.event.date) || b.event.odometerKm - a.event.odometerKm)
    return { partTypeId, name, category: categoryOfPart(name), entries }
  }).sort((a, b) => a.name.localeCompare(b.name))
}
