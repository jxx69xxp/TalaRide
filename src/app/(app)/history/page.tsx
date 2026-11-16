'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUserDb } from '@/components/UserDbProvider'
import { formatDistance } from '@/lib/domain/units'
import type { PartType, Shop } from '@/lib/domain/types'
import { Select, useVehicles } from '@/features/vehicles/shared'
import { cursorOf, historyFor, type HistoryFilter, type HistoryRow } from '@/features/service/queries'
import { StorageBanner } from '@/features/service/StorageBanner'

const PAGE = 20
const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

export default function History() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const [vehicleId, setVehicleId] = useState('')
  const [partTypeId, setPartTypeId] = useState('')
  const [shopId, setShopId] = useState('')
  const [category, setCategory] = useState('')
  const [rows, setRows] = useState<HistoryRow[] | null>(null)
  const [more, setMore] = useState(false)
  const partTypes = useLiveQuery(async () => ((await db.table('part_types').toArray()) as PartType[]).filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)), [db]) ?? []
  const shops = useLiveQuery(async () => ((await db.table('shops').toArray()) as Shop[]).filter((s) => !s.deletedAt), [db]) ?? []
  // Re-run when any event or item changes (e.g. a sync pulled new rows or a delete).
  const stamp = useLiveQuery(async () => {
    const latest = async (t: string) => ((await db.table(t).toArray()) as { updatedAt: string }[]).reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '')
    return `${await latest('service_events')}|${await latest('service_items')}`
  }, [db])

  const filter = useCallback((): Omit<HistoryFilter, 'limit'> => ({
    vehicleId: vehicleId || undefined, partTypeId: partTypeId || undefined, shopId: shopId || undefined,
    category: (category || undefined) as HistoryFilter['category'],
  }), [vehicleId, partTypeId, shopId, category])

  useEffect(() => {
    let live = true
    void historyFor(db, { ...filter(), limit: PAGE + 1 }).then((r) => {
      if (!live) return
      setMore(r.length > PAGE)
      setRows(r.slice(0, PAGE))
    })
    return () => { live = false }
  }, [db, filter, stamp])

  const loadMore = async () => {
    if (!rows?.length) return
    const r = await historyFor(db, { ...filter(), limit: PAGE + 1, before: cursorOf(rows.at(-1)!.event) })
    setMore(r.length > PAGE)
    setRows([...rows, ...r.slice(0, PAGE)])
  }

  const unitOf = (id: string) => vehicles?.find((v) => v.id === id)?.unit ?? 'km'
  const names = new Map(partTypes.map((p) => [p.id, p.name]))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">History</h1>
        <Link href="/service/new" className="flex min-h-tap items-center rounded-card bg-primary px-4 font-medium text-primary-text">Log service</Link>
      </div>
      <StorageBanner />
      <div className="grid grid-cols-2 gap-2">
        <Select label="Vehicle" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
          <option value="">All</option>{vehicles?.map((v) => <option key={v.id} value={v.id}>{v.nickname}</option>)}
        </Select>
        <Select label="Part" value={partTypeId} onChange={(e) => setPartTypeId(e.target.value)}>
          <option value="">All</option>{partTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select label="Shop" value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="">All</option>{shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All</option><option value="maintenance">Maintenance</option><option value="repair">Repair</option>
        </Select>
      </div>
      {!rows && <p className="text-muted">Loading…</p>}
      {rows?.length === 0 && <EmptyState title="No service logged">Log your first visit to start the history.</EmptyState>}
      {rows?.map(({ event: e, items, shopName }) => (
        <Link key={e.id} href={`/service/detail?id=${e.id}`}>
        <Card className="flex flex-col gap-1">
          <div className="flex justify-between gap-2">
            <p className="font-medium">{e.date} · <span className="capitalize">{e.category}</span></p>
            <p className="font-medium">{php(e.total)}</p>
          </div>
          <p className="text-sm text-muted">{formatDistance(e.odometerKm, unitOf(e.vehicleId))}{shopName ? ` · ${shopName}` : ''}</p>
          <p className="text-sm">{items.map((i) => names.get(i.partTypeId) ?? i.description).join(', ')}</p>
        </Card>
        </Link>
      ))}
      {more && <Button variant="secondary" onClick={() => void loadMore()}>Load more</Button>}
    </div>
  )
}
