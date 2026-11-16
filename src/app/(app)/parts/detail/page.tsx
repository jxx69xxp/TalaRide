'use client'
import { Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUserDb } from '@/components/UserDbProvider'
import { formatDistance } from '@/lib/domain/units'
import type { PartType } from '@/lib/domain/types'
import { useVehicles } from '@/features/vehicles/shared'
import { historyFor } from '@/features/service/queries'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

function Detail() {
  const sp = useSearchParams()
  const type = sp.get('type')
  const vehicleId = sp.get('vehicle') || undefined
  const db = useUserDb()
  const vehicles = useVehicles()
  const name = useLiveQuery(async () => (type ? ((await db.table('part_types').get(type)) as PartType | undefined)?.name : undefined), [db, type])
  const rows = useLiveQuery(async () => (type ? historyFor(db, { partTypeId: type, vehicleId, limit: 1000 }) : []), [db, type, vehicleId])
  const one = vehicles?.find((v) => v.id === vehicleId)
  if (!type) return <p className="text-muted">Part not found.</p>
  if (!rows || !vehicles) return <p className="text-muted">Loading…</p>
  return (
    <div className="flex flex-col gap-3">
      <Link href="/parts" className="flex min-h-tap items-center text-primary">Back to parts</Link>
      <h1 className="text-xl font-semibold">{name ?? 'Part'}{one ? ` · ${one.nickname}` : ''}</h1>
      {rows.length === 0 && <EmptyState title="Never logged">This part has no service history yet.</EmptyState>}
      {rows.flatMap(({ event: e, items, shopName }) =>
        items.filter((i) => i.partTypeId === type).map((i) => {
          const unit = vehicles.find((v) => v.id === e.vehicleId)?.unit ?? 'km'
          return (
            <Card key={i.id} className="flex flex-col gap-1">
              <p className="font-medium">{e.date} · {formatDistance(e.odometerKm, unit)}{one ? '' : ` · ${vehicles.find((v) => v.id === e.vehicleId)?.nickname ?? ''}`}</p>
              <p className="text-sm text-muted">
                {shopName ?? 'No shop'} · {php(i.cost)}{i.partBrand ? ` · ${i.partBrand}` : ''}
                {i.warrantyMonths || i.warrantyDistanceKm
                  ? ` · Warranty ${[i.warrantyMonths ? `${i.warrantyMonths} mo` : '', i.warrantyDistanceKm ? formatDistance(i.warrantyDistanceKm, unit) : ''].filter(Boolean).join(' / ')}`
                  : ''}
              </p>
            </Card>
          )
        }))}
    </div>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Detail /></Suspense>
}
