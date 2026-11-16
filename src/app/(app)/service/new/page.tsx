'use client'
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { EmptyState } from '@/components/ui/EmptyState'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { fromKm } from '@/lib/domain/units'
import type { PartType, ServiceEvent, ServiceItem, ServiceRule } from '@/lib/domain/types'
import { readingsFor } from '@/lib/local/repo'
import { Select, useToday, useVehicles } from '@/features/vehicles/shared'
import { logService, updateServiceEvent, type ServiceInput } from '@/features/service/actions'
import { StorageBanner } from '@/features/service/StorageBanner'
import { amount, blankItem, ItemFields, MONEY_ERROR, OTHER, validateItem, type ItemErrors, type ItemForm } from '@/features/service/ItemFields'
import { isIntIn, isMoney, MAX_MONEY, MAX_ODOMETER } from '@/lib/domain/limits'

const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

function NewService() {
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const params = useSearchParams()
  const ruleId = params.get('rule')
  const editId = params.get('id')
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
    if (Math.round((e.laborCost + e.partsCost) * 100) !== Math.round(e.total * 100)) setOverride(String(e.total))
    setItems(its.map((i) => blankItem({
      id: i.id, partTypeId: i.partTypeId, description: i.description, replaced: i.partReplaced, brand: i.partBrand,
      partNumber: i.partNumber, condition: i.partCondition ?? '', cost: String(i.cost),
      warrantyMonths: i.warrantyMonths == null ? '' : String(i.warrantyMonths),
      warrantyDistance: i.warrantyDistanceKm == null ? '' : String(fromKm(i.warrantyDistanceKm, unit)),
    })))
  }, [editing, loaded])

  useEffect(() => { if (!date) setDate(today) }, [today, date])
  useEffect(() => { if (!vid && vehicles?.length) setVid(prefill?.vehicleId ?? vehicles[0].id) }, [vehicles, vid, prefill])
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
        router.replace('/history')
      }
    } catch (err) {
      setFailure(`Could not save: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void submit() }} noValidate>
      <h1 className="text-xl font-semibold">{editId ? 'Edit service' : 'Log service'}</h1>
      <StorageBanner />
      <Select label="Vehicle" value={vid} onChange={(e) => { setVid(e.target.value); setOdoTouched(false) }}>
        {vehicles.map((x) => <option key={x.id} value={x.id}>{x.nickname}</option>)}
      </Select>
      <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <Field label={`Odometer (${v.unit})`} inputMode="numeric" value={odo} error={errors.odo} onChange={(e) => { setOdo(e.target.value); setOdoTouched(true) }} />
      <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
        <option value="maintenance">Maintenance</option><option value="repair">Repair</option>
      </Select>
      <Select label="Shop" value={shopId} onChange={(e) => setShopId(e.target.value)}>
        <option value="">None</option>
        {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      <Link href="/shops/new" className="flex min-h-tap items-center text-primary">+ New shop</Link>

      {items.map((it, n) => (
        <ItemFields key={n} item={it} index={n} errors={errors.items[n] ?? {}} unit={v.unit} scheduleTypes={scheduleTypes} otherTypes={otherTypes}
          onChange={(p) => patch(n, p)} onRemove={items.length > 1 ? () => setItems((xs) => xs.filter((_, i) => i !== n)) : undefined} />
      ))}
      <Button variant="secondary" onClick={() => setItems((xs) => [...xs, blankItem()])}>Add item</Button>

      <Field label="Labor cost (PHP)" inputMode="decimal" value={labor} error={errors.labor} onChange={(e) => setLabor(e.target.value)} />
      <Field label="Total override (PHP, optional)" inputMode="decimal" value={override} error={errors.override} onChange={(e) => setOverride(e.target.value)} />
      <p className="text-sm text-muted" aria-live="polite">Parts {php(partsTotal)} · Total {php(total)}</p>
      <Field label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <label className="flex flex-col gap-1 text-sm font-medium">
        {editId ? 'Add receipt photos' : 'Receipt photos'}
        <input type="file" accept="image/*" capture="environment" multiple onChange={(e) => setPhotos([...(e.target.files ?? [])])} />
      </label>
      {photos.length > 0 && <p className="text-sm text-muted">{photos.length} photo{photos.length > 1 ? 's' : ''} attached</p>}
      {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save service'}</Button>
    </form>
  )
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><NewService /></Suspense>
}
