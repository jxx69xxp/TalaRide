'use client'
import { Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Icon } from '@/components/ui/Icon'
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
  const entries = rows.flatMap(({ event: e, items, shopName }) => items.filter((i) => i.partTypeId === type).map((i) => ({ e, i, shopName })))
  const spent = entries.reduce((s, { i }) => s + i.cost, 0)
  return (
    <div className="flex flex-col gap-4">
      <Link href={`/service${vehicleId ? `?vehicle=${vehicleId}` : ''}`} className="flex min-h-tap items-center gap-1 self-start font-semibold text-primary">
        <Icon name="arrow_back" className="size-5" /> Parts &amp; history
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">{name ?? 'Part'}</h1>
        <p className="font-mono text-xs uppercase tracking-wider text-muted">
          {[one?.nickname, `${entries.length} ${entries.length === 1 ? 'replacement' : 'replacements'}`, entries.length ? `${php(spent)} total` : null].filter(Boolean).join(' · ')}
        </p>
      </div>
      {entries.length === 0 && <EmptyState title="Never logged">This part has no service history yet.</EmptyState>}
      {entries.map(({ e, i, shopName }, idx) => {
        const unit = vehicles.find((v) => v.id === e.vehicleId)?.unit ?? 'km'
        const warranty = [i.warrantyMonths ? `${i.warrantyMonths} mo` : '', i.warrantyDistanceKm ? formatDistance(i.warrantyDistanceKm, unit) : ''].filter(Boolean).join(' / ')
        return (
          <Link key={i.id} href={`/service/detail?id=${e.id}`} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col">
                <span className="font-mono text-[15px] font-semibold">{e.date} · {formatDistance(e.odometerKm, unit)}</span>
                <span className="truncate text-xs text-muted">{shopName ?? 'No shop recorded'}{one ? '' : ` · ${vehicles.find((v) => v.id === e.vehicleId)?.nickname ?? ''}`}</span>
              </div>
              <span className={`shrink-0 rounded px-2 py-0.5 font-mono text-[11px] font-bold ${idx ? 'text-muted' : 'bg-ok-bg text-ok'}`}>{idx ? 'Earlier' : 'Current'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-low p-2.5 text-sm">
              <span className="flex flex-col"><span className="text-[11px] uppercase tracking-wider text-muted">Brand</span>{i.partBrand || '—'}</span>
              <span className="flex flex-col text-right"><span className="text-[11px] uppercase tracking-wider text-muted">Cost</span><span className="font-mono font-bold">{php(i.cost)}</span></span>
              <span className="flex flex-col"><span className="text-[11px] uppercase tracking-wider text-muted">Part number</span><span className="font-mono">{i.partNumber || '—'}</span></span>
              <span className="flex flex-col text-right"><span className="text-[11px] uppercase tracking-wider text-muted">Warranty</span>{warranty || '—'}</span>
            </div>
          </Link>
        )
      })}
    </div>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Detail /></Suspense>
}
