'use client'
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { formatDistance } from '@/lib/domain/units'
import type { Attachment, PartType, ServiceEvent, ServiceItem, Shop } from '@/lib/domain/types'
import type { TalaDb } from '@/lib/local/repo'
import { getSupabase } from '@/lib/supabase/browser'
import { fullPhoto } from '@/lib/sync/uploads'
import { useVehicles } from '@/features/vehicles/shared'
import { deleteServiceEvent } from '@/features/service/actions'
import { CONDITIONS, php, Section, tag } from '@/features/service/ItemFields'

const conditionLabel = (c: string | null) => CONDITIONS.find(([v]) => v === c)?.[1]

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
    <Section icon="link" title="Documentation" tag={<span className={tag}>{atts.length} photo{atts.length > 1 ? 's' : ''}</span>}>
      <div className="grid grid-cols-2 gap-3">
        {atts.map(({ a, local }, n) => (
          <button key={a.id} type="button" onClick={() => void open(a, local)} aria-label={`Open receipt photo ${n + 1}`}
            className="flex h-36 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-high text-sm text-muted shadow-sm">
            {thumbs[a.id] ? <img src={thumbs[a.id]} alt="" className="size-full object-cover" />
              : <span className="flex flex-col items-center gap-1"><Icon name="camera" className="size-6" />Photo {n + 1}{!local && <span className="text-xs">Tap to load</span>}</span>}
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
    </Section>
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
  if (!data) return <EmptyState title="Service not found">It may have been deleted. <Link href="/service" className="text-primary">Back to service history</Link></EmptyState>
  const { event: e, items, names, shop } = data
  const v = vehicles.find((x) => x.id === e.vehicleId)
  const unit = v?.unit ?? 'km'

  const remove = async () => {
    if (!window.confirm(`Delete the ${e.date} service and its odometer reading? Reminders will be recalculated.`)) return
    setBusy(true)
    try {
      await deleteServiceEvent(db, user.id, e.id)
      router.replace('/service')
    } catch (err) {
      setBusy(false)
      window.alert(`Could not delete: ${(err as Error).message}`)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/service" className="flex min-h-tap items-center gap-1 self-start text-sm font-semibold text-primary">
        <Icon name="arrow_back" className="size-5" /> Back to service history
      </Link>

      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <div aria-hidden className="pointer-events-none absolute -right-6 -top-8 size-36 rounded-full bg-accent/15 blur-2xl" />
        <div className="relative">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            {v?.plate && <span className="rounded-md border border-accent-border bg-accent-bg px-2 py-0.5 font-mono text-xs font-bold text-warn">{v.plate}</span>}
            <span className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${e.category === 'repair' ? 'border-danger-border bg-danger-bg text-danger' : 'border-ok-border bg-ok-bg text-ok'}`}>{e.category}</span>
          </div>
          <h1 className="font-display text-[22px] font-bold tracking-tight">{e.date}</h1>
          <p className="mt-0.5 text-[13px] text-muted">{v?.nickname ?? 'Vehicle'} · <span className="font-mono font-semibold text-text">{formatDistance(e.odometerKm, unit)}</span></p>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted"><Icon name="store" className="size-4 text-primary" />{shop ?? 'No shop recorded'}</p>
        </div>
      </section>

      <Section icon="checklist" title="Items & Replaced Parts" tag={<span className={tag}>{items.length} recorded</span>}>
        {items.map((i, n) => (
          <div key={i.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface-low p-3.5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="rounded bg-surface-high px-1.5 py-0.5 font-mono text-[11px] font-bold">ITEM #{String(n + 1).padStart(2, '0')}</span>
                  {i.ruleId && <span className="flex items-center gap-1 rounded border border-info-border bg-info-bg px-2 py-0.5 font-mono text-[11px] font-semibold text-info"><Icon name="link" className="size-3.5" />On schedule</span>}
                  <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${i.partReplaced ? 'bg-accent-bg text-warn' : 'bg-surface-high text-muted'}`}>{i.partReplaced ? 'Replaced' : 'Not replaced'}</span>
                </div>
                <h3 className="font-display text-base font-bold">{names.get(i.partTypeId) ?? 'Item'}</h3>
                {i.description && <p className="text-[13px] text-muted">{i.description}</p>}
              </div>
              <span className="shrink-0 font-mono text-[15px] font-bold">{php(i.cost)}</span>
            </div>
            {(i.partBrand || i.partNumber || i.partCondition) && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface p-2.5 text-[13px]">
                {i.partBrand && <div className="col-span-2"><span className="block font-mono text-[11px] font-semibold uppercase text-muted">Brand & spec</span>{i.partBrand}</div>}
                {i.partNumber && <div><span className="block font-mono text-[11px] font-semibold uppercase text-muted">Part number</span><span className="font-mono font-bold tracking-wider">{i.partNumber}</span></div>}
                {i.partCondition && <div><span className="block font-mono text-[11px] font-semibold uppercase text-muted">Condition</span>{conditionLabel(i.partCondition)}</div>}
              </div>
            )}
            {!!(i.warrantyMonths || i.warrantyDistanceKm) && (
              <p className="flex items-center gap-1.5 text-[13px] text-ok"><Icon name="shield" className="size-4" />Warranty {[i.warrantyMonths ? `${i.warrantyMonths} months` : '', i.warrantyDistanceKm ? formatDistance(i.warrantyDistanceKm, unit) : ''].filter(Boolean).join(' / ')}</p>
            )}
          </div>
        ))}
      </Section>

      <Section icon="receipt" title="Financial Breakdown" tag={<span className={tag}>PHP (₱)</span>}>
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-low p-3.5">
          <div className="flex items-center justify-between text-sm font-semibold"><span className="flex items-center gap-2"><Icon name="build" className="size-[18px] text-muted" />Labor cost</span><span className="font-mono">{php(e.laborCost)}</span></div>
          <div className="flex items-center justify-between text-sm font-semibold"><span className="flex items-center gap-2"><Icon name="storage" className="size-[18px] text-muted" />Parts subtotal</span><span className="font-mono">{php(e.partsCost)}</span></div>
          <div className="my-1 h-px bg-border" />
          <div className="flex items-center justify-between">
            <span className="font-display text-base font-bold">Total cost</span>
            <span className="font-mono text-[22px] font-extrabold text-primary">{php(e.total)}</span>
          </div>
        </div>
      </Section>

      <Photos db={db} eventId={e.id} />

      {e.notes && (
        <Section icon="edit" title="Mechanic & Shop Notes">
          <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{e.notes}</p>
        </Section>
      )}

      <div className="flex gap-2">
        <Link href={`/service/new?id=${e.id}`} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-text shadow-sm">
          <Icon name="edit" className="size-5" />Edit
        </Link>
        <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void remove()}>Delete</Button>
      </div>
    </div>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Detail /></Suspense>
}
