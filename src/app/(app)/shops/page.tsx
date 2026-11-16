'use client'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUserDb } from '@/components/UserDbProvider'
import type { Shop } from '@/lib/domain/types'

export default function Shops() {
  const db = useUserDb()
  const shops = useLiveQuery(async () => ((await db.table('shops').toArray()) as Shop[]).filter((s) => !s.deletedAt)
    .sort((a, b) => a.name.localeCompare(b.name)), [db])
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">My shops</h1>
        <div className="flex gap-2">
          <Link href="/nearby" className="flex min-h-tap items-center text-primary">Find nearby</Link>
          <Link href="/shops/new" className="flex min-h-tap items-center text-primary">+ Add</Link>
        </div>
      </div>
      {!shops && <p className="text-muted">Loading…</p>}
      {shops?.length === 0 && <EmptyState title="No shops yet">Add the shops and mechanics you use, or find some nearby.</EmptyState>}
      {shops?.map((s) => (
        <Link key={s.id} href={`/shops/detail?id=${encodeURIComponent(s.id)}`}>
          <Card className="flex flex-col gap-1">
            <p className="font-medium">{s.name}</p>
            {(s.address || s.phone) && <p className="text-sm text-muted">{[s.address, s.phone].filter(Boolean).join(' · ')}</p>}
          </Card>
        </Link>
      ))}
    </div>
  )
}
