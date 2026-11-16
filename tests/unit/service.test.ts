import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { openUserDb, saveRow, type TalaDb } from '@/lib/local/repo'
import { stableId } from '@/lib/local/ids'
import { createVehicleWithSchedule, logMileage } from '@/features/vehicles/actions'
import { logService, type ServiceInput } from '@/features/service/actions'
import { historyFor, cursorOf, partsSummary } from '@/features/service/queries'
import { compressImage } from '@/lib/local/images'
import { templateFor } from '@/lib/domain/templates'

let db: TalaDb
let n = 0
let name = ''
let vid = ''
const U = 'u1'
beforeEach(async () => {
  name = `s${n++}`
  db = openUserDb(name)
  vid = await createVehicleWithSchedule(db, U, {
    nickname: 'Civic', brand: 'Honda', model: 'Civic', year: 2020, powertrain: 'gas', unit: 'km', startOdometer: 1000,
    rules: templateFor('gas').map((r) => ({ ...r, include: true })),
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  db.close()
  await Dexie.delete(`talaride_${name}`)
})

const ptId = async (nm: string) => stableId(U, nm.toLowerCase())
const mk = async (over: Partial<ServiceInput> = {}): Promise<ServiceInput> => ({
  vehicleId: vid, date: '2026-03-01', odometer: 5000, category: 'maintenance', laborCost: 500,
  items: [{ partTypeId: await ptId('Engine oil & filter'), partReplaced: true, cost: 1200 }, { partTypeId: await ptId('Air filter'), partReplaced: true, cost: 300 }],
  ...over,
})
const count = (t: string) => db.table(t).count()

describe('logService', () => {
  it('stores partCondition null (row and outbox) when unspecified, and keeps a chosen value', async () => {
    await logService(db, U, await mk({ items: [
      { partTypeId: await ptId('Engine oil & filter'), partReplaced: true, cost: 1 },
      { partTypeId: await ptId('Air filter'), partReplaced: true, cost: 1, partCondition: '' },
      { partTypeId: await ptId('Cabin filter'), partReplaced: true, cost: 1, partCondition: 'oem' },
    ] }))
    const items: any[] = await db.table('service_items').toArray()
    expect(items.map((i) => i.partCondition).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([null, null, 'oem'])
    const sent: any[] = (await db.outbox.toArray()).filter((e) => e.table === 'service_items').map((e) => e.payload)
    expect(sent.map((p) => p.partCondition).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([null, null, 'oem'])
    expect(sent.every((p) => p.warrantyMonths === null && p.warrantyDistanceKm === null)).toBe(true)
  })

  it('writes 1 event, N items and 1 service odometer reading', async () => {
    const id = await logService(db, U, await mk())
    expect(await count('service_events')).toBe(1)
    expect(await count('service_items')).toBe(2)
    const ev: any = await db.table('service_events').get(id)
    expect(ev.odometerKm).toBe(5000)
    const r: any[] = (await db.table('odometer_readings').toArray()).filter((x) => x.source === 'service')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ readOn: '2026-03-01', valueKm: 5000, vehicleId: vid })
  })

  it('partsCost is the item sum; total = labor + parts unless overridden', async () => {
    const a: any = await db.table('service_events').get(await logService(db, U, await mk()))
    expect(a).toMatchObject({ partsCost: 1500, laborCost: 500, total: 2000 })
    const b: any = await db.table('service_events').get(await logService(db, U, await mk({ totalOverride: 1800 })))
    expect(b.total).toBe(1800)
  })

  it('converts odometer and warranty distance from the vehicle unit', async () => {
    await saveRow(db, 'vehicles', { id: vid, unit: 'mi' }, U)
    const id = await logService(db, U, await mk({
      odometer: 100, items: [{ partTypeId: await ptId('Tires'), partReplaced: true, cost: 1, warrantyDistance: 10 }],
    }))
    expect(((await db.table('service_events').get(id)) as any).odometerKm).toBe(161)
    expect(((await db.table('service_items').toArray()) as any[])[0].warrantyDistanceKm).toBe(16)
  })

  it('reuses an existing part type for a new name, case-insensitively', async () => {
    await saveRow(db, 'part_types', { id: 'pt-bp', name: 'brake pads', deletedAt: null }, U)
    const before = await count('part_types')
    await logService(db, U, await mk({ items: [{ newPartTypeName: ' Brake Pads ', partReplaced: true, cost: 100 }] }))
    expect(await count('part_types')).toBe(before)
    expect(((await db.table('service_items').toArray()) as any[])[0].partTypeId).toBe('pt-bp')
  })

  it('creates a brand-new part type with the stable id', async () => {
    await logService(db, U, await mk({ items: [{ newPartTypeName: 'Cabin Mat', partReplaced: false, cost: 0 }] }))
    const id = await stableId(U, 'cabin mat')
    expect(((await db.table('part_types').get(id)) as any).name).toBe('Cabin Mat')
    expect(((await db.table('service_items').toArray()) as any[])[0].partTypeId).toBe(id)
  })

  it('links ruleId to the active rule for that part type, else null', async () => {
    const oil = await ptId('Engine oil & filter')
    const rule: any = (await db.table('service_rules').where('partTypeId').equals(oil).toArray())[0]
    await logService(db, U, await mk({ items: [{ partTypeId: oil, partReplaced: true, cost: 1 }, { partTypeId: await ptId('Wipers'), partReplaced: true, cost: 1 }] }))
    const items: any[] = await db.table('service_items').toArray()
    expect(items.find((i) => i.partTypeId === oil).ruleId).toBe(rule.id)
    expect(items.find((i) => i.partTypeId !== oil).ruleId ?? null).toBeNull()
  })

  it('ignores inactive or deleted rules when linking', async () => {
    const oil = await ptId('Engine oil & filter')
    for (const r of (await db.table('service_rules').where('partTypeId').equals(oil).toArray()) as any[]) await saveRow(db, 'service_rules', { id: r.id, active: false }, U)
    await logService(db, U, await mk({ items: [{ partTypeId: oil, partReplaced: true, cost: 1 }] }))
    expect(((await db.table('service_items').toArray()) as any[])[0].ruleId ?? null).toBeNull()
  })

  it('stores photos as attachments with blobs', async () => {
    const id = await logService(db, U, await mk({ photos: [new Blob(['aa'], { type: 'image/jpeg' }), new Blob(['bb'], { type: 'image/jpeg' })] }))
    const att: any[] = await db.table('attachments').toArray()
    expect(att).toHaveLength(2)
    expect(att[0]).toMatchObject({ parentType: 'service_event', parentId: id })
    expect(att[0].storagePath).toBe(`${U}/${att[0].id}`)
    expect(await db.table('blobs').get(att[0].id)).toBeTruthy()
  })

  it('is atomic: a mid-way failure leaves nothing behind', async () => {
    const outbox = await count('outbox')
    const events = await count('service_events')
    vi.spyOn(db.table('attachments'), 'put').mockRejectedValue(new Error('boom'))
    await expect(logService(db, U, await mk({ photos: [new Blob(['a'])] }))).rejects.toThrow('boom')
    expect(await count('service_events')).toBe(events)
    expect(await count('service_items')).toBe(0)
    expect(await count('blobs')).toBe(0)
    expect(await count('outbox')).toBe(outbox)
    expect((await db.table('odometer_readings').toArray()).filter((x: any) => x.source === 'service')).toHaveLength(0)
  })

  it('rejects an empty item list', async () => {
    await expect(logService(db, U, await mk({ items: [] }))).rejects.toThrow()
  })
})

describe('mile vehicles', () => {
  beforeEach(async () => {
    await saveRow(db, 'vehicles', { id: vid, unit: 'mi' }, U)
    await saveRow(db, 'odometer_readings', { vehicleId: vid, readOn: '2026-02-01', valueKm: 5001, source: 'manual', flaggedLower: false }, U)
  })
  it('logService with the default (rounded) odometer is not flagged and keeps high km', async () => {
    const id = await logService(db, U, await mk({ odometer: 3107 }))
    expect(((await db.table('service_events').get(id)) as any).odometerKm).toBe(5001)
    expect((await db.table('odometer_readings').toArray()).filter((r: any) => r.source === 'service' && r.flaggedLower)).toHaveLength(0)
  })
  it('logMileage with the default odometer saves without confirmation', async () => {
    expect(await logMileage(db, U, vid, '2026-03-01', 3107, false)).toEqual({ saved: true, needsConfirm: false })
  })
})

describe('historyFor', () => {
  const oil = () => ptId('Engine oil & filter')
  beforeEach(async () => {
    await saveRow(db, 'shops', { id: 'shop1', name: 'Quick Lube', deletedAt: null }, U)
    await logService(db, U, await mk({ date: '2026-01-01', shopId: 'shop1' }))
    await logService(db, U, await mk({ date: '2026-03-01', category: 'repair', items: [{ partTypeId: await ptId('Tires'), partReplaced: true, cost: 9 }] }))
    await logService(db, U, await mk({ date: '2026-02-01' }))
  })

  it('orders by date desc and resolves shop name', async () => {
    const rows = await historyFor(db, { limit: 10 })
    expect(rows.map((r) => r.event.date)).toEqual(['2026-03-01', '2026-02-01', '2026-01-01'])
    expect(rows[2].shopName).toBe('Quick Lube')
    expect(rows[0].shopName).toBeNull()
  })

  it('partTypeId filter includes events with any matching item', async () => {
    const rows = await historyFor(db, { partTypeId: await oil(), limit: 10 })
    expect(rows.map((r) => r.event.date)).toEqual(['2026-02-01', '2026-01-01'])
    expect(rows[0].items).toHaveLength(2)
  })

  it('filters by shop, category and vehicle', async () => {
    expect(await historyFor(db, { shopId: 'shop1', limit: 10 })).toHaveLength(1)
    expect(await historyFor(db, { category: 'repair', limit: 10 })).toHaveLength(1)
    expect(await historyFor(db, { vehicleId: 'nope', limit: 10 })).toHaveLength(0)
  })

  it('pages with the before cursor', async () => {
    const p1 = await historyFor(db, { limit: 2 })
    expect(p1).toHaveLength(2)
    const p2 = await historyFor(db, { limit: 2, before: cursorOf(p1[1].event) })
    expect(p2.map((r) => r.event.date)).toEqual(['2026-01-01'])
  })

  it('skips deleted events', async () => {
    const [first] = await historyFor(db, { limit: 1 })
    await saveRow(db, 'service_events', { id: first.event.id, deletedAt: new Date().toISOString() }, U)
    expect(await historyFor(db, { limit: 10 })).toHaveLength(2)
  })
})

describe('partsSummary', () => {
  it('returns the latest non-deleted item per part type', async () => {
    const oil = await ptId('Engine oil & filter')
    await logService(db, U, await mk({ date: '2026-01-01', odometer: 3000 }))
    const latest = await logService(db, U, await mk({ date: '2026-04-01', odometer: 9000 }))
    const s = await partsSummary(db, vid)
    const o = s.find((x) => x.partTypeId === oil)!
    expect(o).toMatchObject({ partTypeName: 'Engine oil & filter', lastDate: '2026-04-01', lastOdometerKm: 9000, cost: 1200 })
    expect(s).toHaveLength(2)
    await saveRow(db, 'service_events', { id: latest, deletedAt: new Date().toISOString() }, U)
    expect((await partsSummary(db, vid)).find((x) => x.partTypeId === oil)!.lastDate).toBe('2026-01-01')
  })
})

describe('compressImage', () => {
  it('scales the long side down and returns a JPEG', async () => {
    const canvas: any = { getContext: () => ({ drawImage: vi.fn() }), toBlob: (cb: BlobCallback, type: string) => cb(new Blob(['x'], { type })) }
    vi.stubGlobal('document', { createElement: () => canvas })
    vi.stubGlobal('createImageBitmap', async () => ({ width: 3200, height: 1600, close() {} }))
    const out = await compressImage(new Blob(['raw']))
    expect(out.type).toBe('image/jpeg')
    expect([canvas.width, canvas.height]).toEqual([1600, 800])
    await compressImage(new Blob(['raw']), 320)
    expect([canvas.width, canvas.height]).toEqual([320, 160])
    vi.unstubAllGlobals()
  })
})

describe('createVehicleWithSchedule baselines', () => {
  it('rules without a last-done date are queued with null baseline fields', async () => {
    const sent: any[] = (await db.outbox.toArray()).filter((e) => e.table === 'service_rules').map((e) => e.payload)
    expect(sent.length).toBeGreaterThan(0)
    for (const p of sent) expect(p).toMatchObject({ baselineOn: null, baselineOdometerKm: null })
  })
})
