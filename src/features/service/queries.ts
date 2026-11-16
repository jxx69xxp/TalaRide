import type { PartType, ServiceEvent, ServiceItem, Shop } from '@/lib/domain/types'
import type { TalaDb } from '@/lib/local/db'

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
