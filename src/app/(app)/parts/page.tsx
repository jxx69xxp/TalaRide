'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUserDb } from '@/components/UserDbProvider'
import { formatDistance } from '@/lib/domain/units'
import { Select, useVehicles } from '@/features/vehicles/shared'
import { partsSummary } from '@/features/service/queries'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

export default function Parts() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const [vid, setVid] = useState('')
  const v = vehicles?.find((x) => x.id === vid) ?? vehicles?.[0]
  const stamp = useStamp()
  const rows = useLiveQuery(async () => (v ? partsSummary(db, v.id) : []), [db, v?.id, stamp])
  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!v) return <EmptyState title="No vehicles yet">Add a vehicle first.</EmptyState>
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Parts</h1>
      <Select label="Vehicle" value={v.id} onChange={(e) => setVid(e.target.value)}>
        {vehicles.map((x) => <option key={x.id} value={x.id}>{x.nickname}</option>)}
      </Select>
      {rows?.length === 0 && <EmptyState title="No parts logged">Log a service to see when each part was last replaced.</EmptyState>}
      {rows?.map((r) => (
        <Link key={r.partTypeId} href={`/parts/detail?type=${r.partTypeId}&vehicle=${v.id}`}>
          <Card className="flex flex-col gap-1">
            <p className="font-medium">{r.partTypeName}</p>
            <p className="text-sm text-muted">{r.lastDate} · {formatDistance(r.lastOdometerKm, v.unit)}{r.shopName ? ` · ${r.shopName}` : ''} · {php(r.cost)}</p>
          </Card>
        </Link>
      ))}
    </div>
  )
}

/** Changes whenever service rows change, so the summary re-queries after a sync or a new log. */
function useStamp() {
  const db = useUserDb()
  return useLiveQuery(async () => (await db.table('service_events').count()) + ':' + (await db.table('service_items').count()), [db])
}
