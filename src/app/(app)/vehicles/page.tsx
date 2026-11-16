'use client'
import Link from 'next/link'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useVehicles } from '@/features/vehicles/shared'

export default function Vehicles() {
  const vehicles = useVehicles()
  if (!vehicles) return <p className="text-muted">Loading…</p>
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Vehicles</h1>
        <Link href="/vehicles/new" className="flex min-h-tap items-center rounded-card bg-primary px-4 font-medium text-primary-text">Add vehicle</Link>
      </div>
      {vehicles.length === 0 && <EmptyState title="No vehicles yet">Add your car to get a starting maintenance schedule.</EmptyState>}
      {vehicles.map((v) => (
        <Card key={v.id} className="flex items-center justify-between gap-2">
          <div>
            <p className="font-medium">{v.nickname}</p>
            <p className="text-sm text-muted">{v.year} {v.brand} {v.model} · {v.powertrain}</p>
          </div>
          <Link href={`/vehicles/edit?id=${v.id}`} className="flex min-h-tap items-center px-2 text-primary">Edit</Link>
        </Card>
      ))}
      {vehicles.length > 0 && <Link href="/mileage" className="flex min-h-tap items-center text-primary">Log mileage</Link>}
    </div>
  )
}
