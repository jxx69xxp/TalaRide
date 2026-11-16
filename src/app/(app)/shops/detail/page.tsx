'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUserDb } from '@/components/UserDbProvider'
import type { Shop } from '@/lib/domain/types'
import { directionsUrl, safeExternalUrl, telHref } from '@/lib/places/map'
import { historyFor } from '@/features/service/queries'
import { deleteShop } from '@/features/shops/actions'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })
const action = 'flex min-h-tap items-center justify-center rounded-card border border-border bg-surface px-4 font-medium text-primary'
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const

function Detail() {
  const id = useSearchParams().get('id')
  const db = useUserDb()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const shop = useLiveQuery(async () => (id ? ((await db.table('shops').get(id)) as Shop | undefined) ?? null : null), [db, id])
  const rows = useLiveQuery(async () => (id ? historyFor(db, { shopId: id, limit: 1000 }) : []), [db, id])
  if (!id || shop === null || shop?.deletedAt) return <p className="text-muted">Shop not found.</p>
  if (!shop || !rows) return <p className="text-muted">Loading…</p>
  const messenger = shop.messengerUrl ? safeExternalUrl(shop.messengerUrl) : null
  const remove = async () => {
    if (busy || !window.confirm(`Delete ${shop.name}? Past service records keep its name.`)) return
    setBusy(true)
    setErr(null)
    try {
      await deleteShop(db, shop.id)
      router.push('/shops')
    } catch (e) {
      setErr(`Could not delete: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <Link href="/shops" className="flex min-h-tap items-center text-primary">Back to shops</Link>
      <h1 className="text-xl font-semibold">{shop.name}</h1>
      {shop.address && <p className="text-muted">{shop.address}</p>}
      <div className="grid grid-cols-2 gap-2">
        {shop.phone && <a className={action} href={telHref(shop.phone)}>Call</a>}
        {messenger && <a className={action} href={messenger} {...ext}>Messenger</a>}
        {shop.lat != null && shop.lng != null && <a className={action} href={directionsUrl(shop.lat, shop.lng)} {...ext}>Directions</a>}
      </div>
      {shop.messengerUrl && !messenger && <p className="text-sm text-muted">Messenger: {shop.messengerUrl}</p>}
      {shop.notes && <Card><p className="whitespace-pre-wrap">{shop.notes}</p></Card>}
      <h2 className="font-semibold">Service history</h2>
      {rows.length === 0 && <EmptyState title="No services here yet">Pick this shop when you log a service.</EmptyState>}
      {rows.map(({ event: e, items }) => (
        <Card key={e.id} className="flex flex-col gap-1">
          <p className="font-medium">{e.date} · {php(e.total)}</p>
          <p className="text-sm text-muted">{items.map((i) => i.description).filter(Boolean).join(', ') || e.category}</p>
        </Card>
      ))}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex gap-2">
        <Link href={`/shops/new?id=${encodeURIComponent(shop.id)}`} className={`${action} flex-1`}>Edit</Link>
        <Button variant="danger" disabled={busy} onClick={remove}>Delete</Button>
      </div>
    </div>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Detail /></Suspense>
}
