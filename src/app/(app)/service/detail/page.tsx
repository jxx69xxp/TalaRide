'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { formatDistance } from '@/lib/domain/units'
import type { PartType, ServiceEvent, ServiceItem, Shop } from '@/lib/domain/types'
import { useVehicles } from '@/features/vehicles/shared'
import { deleteServiceEvent } from '@/features/service/actions'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

function Detail() {
  const id = useSearchParams().get('id')
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const vehicles = useVehicles()
  const [busy, setBusy] = useState(false)
  const data = useLiveQuery(async () => {
    const event = id ? ((await db.table('service_events').get(id)) as ServiceEvent | undefined) : undefined
    if (!event || event.deletedAt) return null
    const items = ((await db.table('service_items').where('eventId').equals(event.id).toArray()) as ServiceItem[]).filter((i) => !i.deletedAt)
    const names = new Map(((await db.table('part_types').toArray()) as PartType[]).map((p) => [p.id, p.name]))
    const shop = event.shopId ? ((await db.table('shops').get(event.shopId)) as Shop | undefined)?.name ?? null : null
    return { event, items, names, shop }
  }, [db, id])

  if (data === undefined || !vehicles) return <p className="text-muted">Loading…</p>
  if (!data) return <EmptyState title="Service not found">It may have been deleted. <Link href="/history" className="text-primary">Back to history</Link></EmptyState>
  const { event: e, items, names, shop } = data
  const v = vehicles.find((x) => x.id === e.vehicleId)
  const unit = v?.unit ?? 'km'

  const remove = async () => {
    if (!window.confirm(`Delete the ${e.date} service and its odometer reading? Reminders will be recalculated.`)) return
    setBusy(true)
    try {
      await deleteServiceEvent(db, user.id, e.id)
      router.replace('/history')
    } catch (err) {
      setBusy(false)
      window.alert(`Could not delete: ${(err as Error).message}`)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Link href="/history" className="flex min-h-tap items-center text-primary">Back to history</Link>
      <h1 className="text-xl font-semibold">{e.date} · <span className="capitalize">{e.category}</span></h1>
      <Card className="flex flex-col gap-1">
        <p>{v?.nickname ?? 'Vehicle'} · {formatDistance(e.odometerKm, unit)}</p>
        <p className="text-sm text-muted">{shop ?? 'No shop'}</p>
        <p className="text-sm">Labor {php(e.laborCost)} · Parts {php(e.partsCost)} · <span className="font-medium">Total {php(e.total)}</span></p>
        {e.notes && <p className="text-sm">{e.notes}</p>}
      </Card>
      {items.map((i) => (
        <Card key={i.id} className="flex flex-col gap-1">
          <p className="font-medium">{names.get(i.partTypeId) ?? 'Item'} · {php(i.cost)}</p>
          <p className="text-sm text-muted">
            {[i.description, i.partReplaced ? 'Replaced' : 'Not replaced', i.partBrand, i.partNumber, i.partCondition].filter(Boolean).join(' · ')}
          </p>
          {!!(i.warrantyMonths || i.warrantyDistanceKm) && (
            <p className="text-sm text-muted">Warranty {[i.warrantyMonths ? `${i.warrantyMonths} months` : '', i.warrantyDistanceKm ? formatDistance(i.warrantyDistanceKm, unit) : ''].filter(Boolean).join(' / ')}</p>
          )}
        </Card>
      ))}
      <div className="flex gap-2">
        <Link href={`/service/new?id=${e.id}`} className="flex min-h-tap flex-1 items-center justify-center rounded-card border border-border bg-surface px-4 font-medium">Edit</Link>
        <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void remove()}>Delete</Button>
      </div>
    </div>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Detail /></Suspense>
}
