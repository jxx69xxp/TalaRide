'use client'
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { formatDistance } from '@/lib/domain/units'
import type { Attachment, PartType, ServiceEvent, ServiceItem, Shop } from '@/lib/domain/types'
import type { TalaDb } from '@/lib/local/repo'
import { getSupabase } from '@/lib/supabase/browser'
import { fullPhoto } from '@/lib/sync/uploads'
import { useVehicles } from '@/features/vehicles/shared'
import { deleteServiceEvent } from '@/features/service/actions'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

/** Receipt thumbnails from local blobs; tap opens the full image (local until uploaded, else a signed URL). */
function Photos({ db, eventId }: { db: TalaDb; eventId: string }) {
  const atts = useLiveQuery(async () => {
    const rows = ((await db.table('attachments').toArray()) as Attachment[])
      .filter((a) => a.parentType === 'service_event' && a.parentId === eventId && !a.deletedAt)
    return Promise.all(rows.map(async (a) => ({ a, local: await db.blobs.get(a.id) })))
  }, [db, eventId])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [full, setFull] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    const urls: Record<string, string> = {}
    for (const { a, local } of atts ?? []) if (local?.blob instanceof Blob) urls[a.id] = URL.createObjectURL(local.blob)
    setThumbs(urls)
    return () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u))
  }, [atts])
  // Revoke the open full-size object URL when it changes or on unmount.
  useEffect(() => () => { if (full?.startsWith('blob:')) URL.revokeObjectURL(full) }, [full])

  if (!atts?.length) return null
  const open = async (a: Attachment, local: Record<string, unknown> | undefined) => {
    setMsg(null)
    try {
      const src = await fullPhoto(local, navigator.onLine, async () => {
        const { data, error } = await getSupabase().storage.from('attachments').createSignedUrl(a.storagePath, 300)
        if (error || !data) throw new Error(error?.message ?? 'no URL')
        return data.signedUrl
      })
      if (src === null) return setMsg('Connect to the internet to see the full photo.')
      setFull(typeof src === 'string' ? src : URL.createObjectURL(src))
    } catch (err) {
      setMsg(`Could not open the photo: ${(err as Error).message}`)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">Receipt photos</h2>
      <div className="flex flex-wrap gap-2">
        {atts.map(({ a, local }, n) => (
          <button key={a.id} type="button" onClick={() => void open(a, local)} aria-label={`Open receipt photo ${n + 1}`}
            className="flex size-24 items-center justify-center overflow-hidden rounded-card border border-border bg-surface text-sm text-muted">
            {thumbs[a.id] ? <img src={thumbs[a.id]} alt="" className="size-full object-cover" /> : `Photo ${n + 1}`}
          </button>
        ))}
      </div>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      {full && (
        <div role="dialog" aria-label="Receipt photo" className="fixed inset-0 z-20 flex flex-col gap-2 bg-bg p-4">
          <Button variant="secondary" onClick={() => setFull(null)}>Close</Button>
          <img src={full} alt="Receipt" className="min-h-0 flex-1 object-contain" />
        </div>
      )}
    </section>
  )
}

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
      <Photos db={db} eventId={e.id} />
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
