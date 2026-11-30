'use client'
import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Field } from '@/components/ui/Field'
import { Icon } from '@/components/ui/Icon'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { fromKm } from '@/lib/domain/units'
import type { PartType, ServiceEvent, ServiceItem, ServiceRule } from '@/lib/domain/types'
import { readingsFor } from '@/lib/local/repo'
import { Select, useToday, useVehicles } from '@/features/vehicles/shared'
import { logService, updateServiceEvent, type ServiceInput } from '@/features/service/actions'
import { StorageBanner } from '@/features/service/StorageBanner'
import { amount, blankItem, ItemFields, MONEY_ERROR, OTHER, php, Section, tag, validateItem, type ItemErrors, type ItemForm } from '@/features/service/ItemFields'
import { useSyncStatus } from '@/lib/sync/engine'
import { useVehiclePhotoUrl } from '@/features/vehicles/photo'
import { isIntIn, isMoney, MAX_MONEY, MAX_ODOMETER } from '@/lib/domain/limits'

const kb = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Vehicle photo slot: shows the photo when the vehicles feature provides one, else a car icon. */
function VehiclePhoto({ vehicleId }: { vehicleId: string }) {
  const url = useVehiclePhotoUrl(useUserDb(), vehicleId)
  return (
    <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-high text-muted shadow-inner">
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <Icon name="car" className="size-7" />}
    </span>
  )
}

/** Object URLs for the picked photos, revoked when the list changes. */
const usePreviews = (files: File[]) => {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((x) => URL.revokeObjectURL(x)), [urls])
  return urls
}

function NewService() {
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const params = useSearchParams()
  const ruleId = params.get('rule')
  const editId = params.get('id')
  const vehicleParam = params.get('vehicle')
  const vehicles = useVehicles()
  const today = useToday()
  const [vid, setVid] = useState('')
  const [date, setDate] = useState('')
  const [odo, setOdo] = useState('')
  const [odoTouched, setOdoTouched] = useState(false)
  const [category, setCategory] = useState<'maintenance' | 'repair'>('maintenance')
  const [shopId, setShopId] = useState('')
  const [labor, setLabor] = useState('')
  const [override, setOverride] = useState('')
  const [notes, setNotes] = useState('')
  const [photos, setPhotos] = useState<File[]>([])
  const [items, setItems] = useState<ItemForm[]>([blankItem()])
  const [errors, setErrors] = useState<{ odo?: string; labor?: string; override?: string; items: ItemErrors[] }>({ items: [] })
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showOverride, setShowOverride] = useState(false)
  const status = useSyncStatus()
  const previews = usePreviews(photos)

  const shops = useLiveQuery(async () => ((await db.table('shops').toArray()) as { id: string; name: string; deletedAt: string | null }[]).filter((s) => !s.deletedAt), [db]) ?? []
  const partTypes = useLiveQuery(async () => ((await db.table('part_types').toArray()) as PartType[]).filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)), [db]) ?? []
  const rules = useLiveQuery(async () => (vid ? ((await db.table('service_rules').where('vehicleId').equals(vid).toArray()) as ServiceRule[]).filter((r) => r.active && !r.deletedAt) : []), [db, vid]) ?? []
  const prefill = useLiveQuery(async () => (ruleId ? ((await db.table('service_rules').get(ruleId)) as ServiceRule | undefined) : undefined), [db, ruleId])

  const editing = useLiveQuery(async () => {
    if (!editId) return null
    if (!vehicles) return undefined // still loading
    const event = (await db.table('service_events').get(editId)) as ServiceEvent | undefined
    if (!event || event.deletedAt) return null
    const its = ((await db.table('service_items').where('eventId').equals(editId).toArray()) as ServiceItem[]).filter((i) => !i.deletedAt)
    const veh = vehicles?.find((x) => x.id === event.vehicleId)
    return veh ? { event, items: its, unit: veh.unit } : null
  }, [db, editId, vehicles])
  // Edit: prefill the whole form once from the stored event.
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (!editing || loaded) return
    const { event: e, items: its, unit } = editing
    setLoaded(true)
    setVid(e.vehicleId); setDate(e.date); setOdo(String(fromKm(e.odometerKm, unit))); setOdoTouched(true)
    setCategory(e.category); setShopId(e.shopId ?? ''); setLabor(String(e.laborCost)); setNotes(e.notes)
    if (Math.round((e.laborCost + e.partsCost) * 100) !== Math.round(e.total * 100)) { setOverride(String(e.total)); setShowOverride(true) }
    setItems(its.map((i) => blankItem({
      id: i.id, partTypeId: i.partTypeId, description: i.description, replaced: i.partReplaced, brand: i.partBrand,
      partNumber: i.partNumber, condition: i.partCondition ?? '', cost: String(i.cost),
      warrantyMonths: i.warrantyMonths == null ? '' : String(i.warrantyMonths),
      warrantyDistance: i.warrantyDistanceKm == null ? '' : String(fromKm(i.warrantyDistanceKm, unit)),
    })))
  }, [editing, loaded])

  useEffect(() => { if (!date) setDate(today) }, [today, date])
  useEffect(() => {
    if (vid || !vehicles?.length) return
    const wanted = prefill?.vehicleId ?? vehicleParam
    setVid(vehicles.some((x) => x.id === wanted) ? wanted! : vehicles[0].id)
  }, [vehicles, vid, prefill, vehicleParam])
  // Mark done: prefill the item once from the rule.
  const [prefilled, setPrefilled] = useState(false)
  useEffect(() => {
    if (!prefill || prefilled) return
    setPrefilled(true)
    setVid(prefill.vehicleId)
    setItems([blankItem({ partTypeId: prefill.partTypeId, description: prefill.name, replaced: prefill.kind === 'replace' })])
  }, [prefill, prefilled])

  const v = vehicles?.find((x) => x.id === vid)
  useEffect(() => {
    if (!v || odoTouched || editId) return
    void readingsFor(db, v.id).then((rs) => {
      const high = Math.max(0, ...rs.filter((r) => !r.deleted && !r.flaggedLower).map((r) => r.valueKm))
      setOdo(high ? String(fromKm(high, v.unit)) : '')
    })
  }, [db, v, odoTouched, editId])

  if (!vehicles) return <p className="text-muted">Loading…</p>
  if (!v) return <EmptyState title="No vehicles yet">Add a vehicle first.</EmptyState>
  if (editId && editing === null) return <EmptyState title="Service not found">It may have been deleted.</EmptyState>
  if (editId && !loaded) return <p className="text-muted">Loading…</p>

  const scheduleIds = new Set(rules.map((r) => r.partTypeId))
  const scheduleTypes = partTypes.filter((p) => scheduleIds.has(p.id))
  const otherTypes = partTypes.filter((p) => !scheduleIds.has(p.id))
  const partsTotal = items.reduce((s, i) => s + (isMoney(i.cost) ? Number(i.cost) : 0), 0)
  const laborNum = isMoney(labor) ? Number(labor) : 0
  const total = override.trim() && isMoney(override) ? Number(override) : laborNum + partsTotal
  const patch = (n: number, p: Partial<ItemForm>) => setItems((xs) => xs.map((x, i) => (i === n ? { ...x, ...p } : x)))

  const submit = async () => {
    if (busy) return
    const e = {
      odo: isIntIn(odo, 0, MAX_ODOMETER) ? undefined : 'Enter a whole number from 0 to 2,000,000',
      labor: !labor.trim() || isMoney(labor) ? undefined : MONEY_ERROR,
      // Each amount can be in range while the sums are not.
      override: override.trim() && !isMoney(override) ? MONEY_ERROR
        : partsTotal > MAX_MONEY || total > MAX_MONEY ? 'The total is too large (max 9,999,999,999.99)' : undefined,
      items: items.map(validateItem),
    }
    setErrors(e)
    if (e.override) setShowOverride(true)
    if (e.odo || e.labor || e.override || e.items.some((x) => Object.keys(x).length)) return
    setBusy(true)
    setFailure(null)
    try {
      const input: ServiceInput = {
        vehicleId: v.id, date: date || today, odometer: Number(odo), category, shopId: shopId || undefined,
        laborCost: amount(labor), totalOverride: override.trim() ? Number(override) : undefined, notes, photos,
        items: items.map((i) => ({
          id: i.id, ...(i.partTypeId === OTHER ? { newPartTypeName: i.newName } : { partTypeId: i.partTypeId }),
          description: i.description, partReplaced: i.replaced, partBrand: i.brand, partNumber: i.partNumber,
          partCondition: i.condition as '', cost: amount(i.cost),
          warrantyMonths: i.warrantyMonths.trim() ? Number(i.warrantyMonths) : undefined,
          warrantyDistance: i.warrantyDistance.trim() ? Number(i.warrantyDistance) : undefined,
        })),
      }
      if (editId) {
        await updateServiceEvent(db, user.id, editId, input)
        router.replace(`/service/detail?id=${editId}`)
      } else {
        await logService(db, user.id, input)
        router.replace('/service')
      }
    } catch (err) {
      setFailure(`Could not save: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const label = (t: string, right?: React.ReactNode) => (
    <span className="flex items-center justify-between gap-2 text-[13px] font-semibold">{t}{right}</span>
  )
  const box = 'relative flex min-h-12 items-center rounded-xl border border-border-strong bg-surface px-3.5 shadow-sm focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25'
  const offline = !status.online || status.workOffline
  const ident = [v.brand, v.model, v.variant].filter(Boolean).join(' ')

  return (
    <form className="flex flex-col gap-4 pb-28" onSubmit={(e) => { e.preventDefault(); void submit() }} noValidate>
      {offline && !user.local && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-3.5 py-2.5 shadow-sm">
          <span aria-hidden className="relative flex size-2.5 shrink-0"><span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" /><span className="relative size-2.5 rounded-full bg-accent" /></span>
          <span className="flex min-w-0 flex-col">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-warn">Offline mode active</span>
            <span className="truncate text-xs text-muted">Offline logging active — will sync automatically when connected</span>
          </span>
        </div>
      )}
      <StorageBanner />

      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <div aria-hidden className="pointer-events-none absolute -right-6 -top-8 size-36 rounded-full bg-accent/15 blur-2xl" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              {v.plate && <span className="rounded-md border border-accent-border bg-accent-bg px-2 py-0.5 font-mono text-xs font-bold text-warn">{v.plate}</span>}
              {ident && <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-muted">{ident}</span>}
            </div>
            <h1 className="truncate font-display text-[22px] font-bold tracking-tight">{editId ? 'Edit Service Event' : 'Log Service Event'}</h1>
            <p className="mt-0.5 text-[13px] text-muted">{v.nickname}{v.year ? ` · ${v.year}` : ''}</p>
          </div>
          <VehiclePhoto vehicleId={v.id} />
        </div>
        {vehicles.length > 0 && (
          <div className="relative mt-3">
            <Select label="Vehicle" value={vid} onChange={(e) => { setVid(e.target.value); setOdoTouched(false) }}>
              {vehicles.map((x) => <option key={x.id} value={x.id}>{x.nickname}{x.plate ? ` (${x.plate})` : ''}</option>)}
            </Select>
          </div>
        )}
      </section>

      <Section icon="event" title="1. Event Metadata" tag={<span className={tag}>{editId ? 'EDITING' : 'NEW ENTRY'}</span>}>
        <label className="flex flex-col gap-1.5">
          {label('Service date')}
          <span className={box}>
            <Icon name="event" className="mr-2 size-5 text-muted" />
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full bg-transparent text-[15px] font-medium outline-none" />
          </span>
        </label>
        <label className="flex flex-col gap-1.5">
          {label(`Current odometer (${v.unit})`, <span className="flex items-center gap-1 font-mono text-[11px] font-medium text-ok"><Icon name="check_circle" className="size-3.5" />Saved as a reading too</span>)}
          <span className={box}>
            <Icon name="speed" className="mr-2 size-5 text-primary" />
            <input inputMode="numeric" value={odo} aria-invalid={!!errors.odo} aria-describedby={errors.odo ? 'odo-err' : undefined}
              onChange={(e) => { setOdo(e.target.value); setOdoTouched(true) }}
              className="w-full bg-transparent font-mono text-[22px] font-bold tracking-tight outline-none" />
            <span className="ml-2 shrink-0 font-mono text-[13px] font-semibold text-muted">{v.unit}</span>
          </span>
          {errors.odo && <span id="odo-err" role="alert" className="text-xs text-danger">{errors.odo}</span>}
        </label>
        <div className="flex flex-col gap-1.5">
          <span id="cat-label" className="text-[13px] font-semibold">Service classification</span>
          <div role="radiogroup" aria-labelledby="cat-label" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-high p-1">
            {([['maintenance', 'Maintenance', 'build'], ['repair', 'Repair', 'warning']] as const).map(([c, l, i]) => (
              <button key={c} type="button" role="radio" aria-checked={category === c} onClick={() => setCategory(c)}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg font-display text-sm ${category === c ? 'bg-primary font-bold text-primary-text shadow-sm' : 'font-semibold text-muted'}`}>
                <Icon name={i} className="size-[18px]" />{l}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1.5">
          {label('Servicing shop / bay')}
          <span className={box}>
            <Icon name="store" className="mr-2 size-5 text-muted" />
            <select value={shopId} onChange={(e) => setShopId(e.target.value)} className="w-full appearance-none bg-transparent pr-8 text-sm font-medium outline-none">
              <option value="">No shop (DIY or unknown)</option>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Icon name="expand_more" className="pointer-events-none absolute right-3 size-5 text-muted" />
          </span>
        </label>
        <Link href="/shops/new" className="-mt-1 flex min-h-tap items-center gap-1 self-start text-xs font-semibold text-primary">
          <Icon name="add_circle" className="size-4" /> Add new shop / mechanic
        </Link>
      </Section>

      <Section icon="checklist" title="2. Items & Replaced Parts" tag={<span className={tag}>{items.length} recorded</span>}>
        {items.map((it, n) => (
          <ItemFields key={n} item={it} index={n} errors={errors.items[n] ?? {}} unit={v.unit} scheduleTypes={scheduleTypes} otherTypes={otherTypes}
            onSchedule={!!it.partTypeId && scheduleIds.has(it.partTypeId)}
            onChange={(p) => patch(n, p)} onRemove={items.length > 1 ? () => setItems((xs) => xs.filter((_, i) => i !== n)) : undefined} />
        ))}
        <button type="button" onClick={() => setItems((xs) => [...xs, blankItem()])}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface-high font-display text-sm font-bold transition active:scale-[0.99]">
          <Icon name="add_circle" className="size-5 text-primary" /> Add another item or part
        </button>
      </Section>

      <Section icon="receipt" title="3. Financial Breakdown" tag={<span className={tag}>PHP (₱)</span>}>
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-low p-3.5">
          <label className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold"><Icon name="build" className="size-[18px] text-muted" />Labor cost</span>
            <span className="flex h-11 w-40 items-center rounded-lg border border-border-strong bg-surface px-3 shadow-sm focus-within:border-accent">
              <span className="font-mono text-[13px] font-semibold text-muted">₱</span>
              <input inputMode="decimal" value={labor} onChange={(e) => setLabor(e.target.value)} aria-invalid={!!errors.labor}
                className="w-full bg-transparent text-right font-mono text-[15px] font-bold outline-none" />
            </span>
          </label>
          {errors.labor && <p role="alert" className="text-xs text-danger">{errors.labor}</p>}
          <div className="flex items-center justify-between gap-2 py-1">
            <span className="flex items-center gap-2 text-sm font-semibold"><Icon name="storage" className="size-[18px] text-muted" />Parts subtotal</span>
            <span className="flex items-center gap-2">
              <span className="rounded bg-surface-high px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-muted">Auto</span>
              <span className="font-mono text-base font-bold">{php(partsTotal)}</span>
            </span>
          </div>
          <div className="my-1 h-px bg-border" />
          <div className="flex items-center justify-between gap-2 pt-1">
            <div>
              <div className="font-display text-base font-bold">Total cost</div>
              <button type="button" onClick={() => setShowOverride((x) => !x)} aria-expanded={showOverride}
                className="mt-0.5 flex min-h-tap items-center gap-1 font-mono text-[11px] font-bold text-primary underline">
                <Icon name="tune" className="size-3.5" />Manual override
              </button>
            </div>
            <div className="text-right" aria-live="polite">
              <div className="font-mono text-[22px] font-extrabold text-primary">{php(total)}</div>
              {override.trim() && isMoney(override) && <div className="font-mono text-[11px] font-semibold text-muted">Overridden</div>}
            </div>
          </div>
          {showOverride && (
            <Field label="Total override (PHP, optional)" inputMode="decimal" value={override} error={errors.override} onChange={(e) => setOverride(e.target.value)} />
          )}
          {!showOverride && errors.override && <p role="alert" className="text-xs text-danger">{errors.override}</p>}
        </div>
      </Section>

      <Section icon="link" title="4. Documentation" tag={<span className="font-mono text-[11px] font-medium text-muted">Saved on this phone first</span>}>
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold">{editId ? 'Add receipt & work order photos' : 'Receipt & work order photos'}</span>
          <div className="grid grid-cols-2 gap-3">
            {previews.map((src, n) => (
              <div key={src} className="relative flex h-36 flex-col justify-end overflow-hidden rounded-xl border border-border bg-surface-high p-2 shadow-sm">
                <img src={src} alt={`Receipt photo ${n + 1}`} className="absolute inset-0 size-full object-cover" />
                <div className="relative flex w-full items-center justify-between">
                  <span className="rounded bg-inverse/70 px-1.5 py-0.5 font-mono text-[10px] text-inverse-text">{kb(photos[n].size)}</span>
                  <button type="button" onClick={() => setPhotos((ps) => ps.filter((_, i) => i !== n))}
                    className="flex size-11 items-center justify-center rounded bg-inverse/70 text-inverse-text">
                    <Icon name="close" label={`Remove photo ${n + 1}`} className="size-4" />
                  </button>
                </div>
              </div>
            ))}
            <label className="flex h-36 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-border-strong bg-surface-low p-3 text-center focus-within:ring-2 focus-within:ring-accent">
              <span className="flex size-10 items-center justify-center rounded-full bg-accent-bg text-primary shadow-sm"><Icon name="camera" className="size-[22px]" /></span>
              <span className="text-[13px] font-bold">Snap or add photo</span>
              <span className="font-mono text-[10px] leading-none text-muted">Compressed before saving</span>
              <input type="file" accept="image/*" capture="environment" multiple className="sr-only"
                onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; setPhotos((ps) => [...ps, ...fs]) }} />
            </label>
          </div>
          {editId && <p className="text-xs text-muted">Photos already saved stay on the service detail page.</p>}
        </div>
        <label className="flex flex-col gap-1.5">
          {label('Mechanic & shop notes', <Icon name="edit" className="size-[18px] text-muted" />)}
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
            className="resize-none rounded-xl border border-border-strong bg-surface p-2.5 text-[13px] leading-relaxed shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25" />
        </label>
      </Section>

      {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-surface/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur-md">
        <div className="mx-auto flex max-w-xl flex-col gap-1.5">
          <button type="submit" disabled={busy}
            className="flex h-14 w-full items-center justify-between rounded-2xl bg-primary px-4 font-display font-bold text-primary-text shadow-md transition active:scale-[0.98] disabled:opacity-70">
            <span className="flex items-center gap-2.5"><Icon name={busy ? 'sync' : 'save'} className={`size-6 ${busy ? 'animate-spin' : ''}`} />
              <span className="text-[17px] tracking-tight">{busy ? 'Saving…' : 'Save Service Record'}</span></span>
            <span className="flex flex-col items-end leading-none">
              <span className="font-mono text-[19px] font-black tracking-tight">{php(total)}</span>
              <span className="mt-1 max-w-32 truncate font-mono text-[10px] font-bold uppercase tracking-wider opacity-90">{v.plate || v.nickname}</span>
            </span>
          </button>
          <p className="flex items-center justify-center gap-1.5 font-mono text-[11px] text-muted">
            <span aria-hidden className="size-1.5 rounded-full bg-ok" />Saved on this phone instantly · no signal needed
          </p>
        </div>
      </div>
    </form>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><NewService /></Suspense>
}
