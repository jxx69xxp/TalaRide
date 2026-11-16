'use client'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUserDb } from '@/components/UserDbProvider'
import { todayIn } from '@/lib/domain/dates'
import { formatDistance } from '@/lib/domain/units'
import type { Unit } from '@/lib/domain/units'
import { dashboardData, type RuleDue } from '@/features/service/queries'
import { ruleLabel } from '@/features/service/schedule'
import { Select, useChosenVehicle, useProfilePrefs, useVehicles } from '@/features/vehicles/shared'

const linkBtn = 'flex min-h-tap items-center justify-center rounded-card px-4 font-medium'
const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

function DueList({ title, items, unit }: { title: string; items: RuleDue[]; unit: Unit }) {
  if (!items.length) return null
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="font-semibold">{title}</h2>
      {items.map(({ rule, due }) => (
        <Card key={rule.id} className="flex items-center justify-between gap-2">
          <div>
            <p className="font-medium">{ruleLabel(rule)}</p>
            <p className="text-sm text-muted">
              {[due.nextDueDate && `Due ${due.nextDueDate}`, due.nextDueOdometerKm != null && `at ${formatDistance(due.nextDueOdometerKm, unit)}`].filter(Boolean).join(' ')}
            </p>
          </div>
          <Link href={`/service/new?rule=${rule.id}`} className={`${linkBtn} bg-primary text-primary-text`}>Mark done</Link>
        </Card>
      ))}
    </section>
  )
}

export default function Home() {
  const db = useUserDb()
  const vehicles = useVehicles()
  const { vehicle, sorted, choose } = useChosenVehicle(vehicles)
  const { tz, lead } = useProfilePrefs()
  const today = todayIn(tz)
  const data = useLiveQuery(() => (vehicle ? dashboardData(db, vehicle.id, today, lead) : undefined), [db, vehicle?.id, today, lead.days, lead.distanceKm])

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!vehicle || !sorted) {
    return (
      <EmptyState title="No vehicles yet">
        <Link href="/vehicles/new" className="text-primary">Add your first vehicle</Link> to start tracking maintenance.
      </EmptyState>
    )
  }
  const unit = vehicle.unit
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Select label="Vehicle" value={vehicle.id} onChange={(e) => choose(e.target.value)}>
            {sorted.map((v) => <option key={v.id} value={v.id}>{v.nickname}</option>)}
          </Select>
        </div>
        <Link href="/vehicles" className="flex min-h-tap items-center px-2 text-sm text-primary">Manage vehicles</Link>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Link href="/mileage" className={`${linkBtn} bg-primary text-primary-text`}>Log mileage</Link>
        <Link href="/service/new" className={`${linkBtn} border border-border bg-surface text-text`}>Log service</Link>
      </div>

      {!data ? <p className="text-muted">Loading…</p> : (
        <>
          <Card>
            <p className="text-sm text-muted">Odometer</p>
            {data.latestReading ? (
              <p className="text-lg font-semibold">
                {formatDistance(data.estimate.projected && data.estimate.valueKm != null ? data.estimate.valueKm : data.latestReading.valueKm, unit)}
                {data.estimate.projected && <span className="ml-1 text-sm font-normal text-muted">estimate</span>}
              </p>
            ) : <p className="text-muted">No readings yet</p>}
            {data.latestReading && (
              <p className="text-sm text-muted">Last logged {formatDistance(data.latestReading.valueKm, unit)} on {data.latestReading.readOn}</p>
            )}
          </Card>

          <DueList title="Overdue" items={data.overdue} unit={unit} />
          <DueList title="Due soon" items={data.dueSoon} unit={unit} />
          {!data.overdue.length && !data.dueSoon.length && !data.needsSetup.length && <p className="text-muted">Nothing due. You are all caught up.</p>}

          {data.needsSetup.length > 0 && (
            <section aria-label="Needs setup" className="flex flex-col gap-2">
              <h2 className="font-semibold">Needs setup</h2>
              <Card>
                <ul className="list-disc pl-5">{data.needsSetup.map(({ rule }) => <li key={rule.id}>{ruleLabel(rule)}</li>)}</ul>
                <Link href={`/schedule?vehicle=${vehicle.id}`} className="mt-2 flex min-h-tap items-center text-primary">Add baselines</Link>
              </Card>
            </section>
          )}

          <section aria-label="Recent services" className="flex flex-col gap-2">
            <h2 className="font-semibold">Recent services</h2>
            {data.recent.length === 0 && <p className="text-muted">No services logged yet.</p>}
            {data.recent.map(({ event, items }) => (
              <Card key={event.id}>
                <p className="font-medium">{event.date} · {formatDistance(event.odometerKm, unit)}</p>
                <p className="text-sm text-muted">{items.length} item{items.length === 1 ? '' : 's'} · {php(event.total)}</p>
              </Card>
            ))}
          </section>

          <Link href={`/schedule?vehicle=${vehicle.id}`} className="flex min-h-tap items-center text-primary">View full schedule</Link>
        </>
      )}
    </div>
  )
}
