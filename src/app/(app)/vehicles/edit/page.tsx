'use client'
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { saveRow } from '@/lib/local/repo'
import { requestSync } from '@/lib/sync/engine'
import type { BodyType, Vehicle } from '@/lib/domain/types'
import { BODY_TYPES, bodyOf, Chips, validateIdentity } from '@/features/vehicles/shared'

function Edit() {
  const id = useSearchParams().get('id')
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const [f, setF] = useState<Record<'nickname' | 'brand' | 'model' | 'year' | 'variant' | 'plate' | 'vin', string> | null>(null)
  const [bodyType, setBodyType] = useState<BodyType>('car')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (!id) return setMissing(true)
    void db.table('vehicles').get(id).then((v: Vehicle | undefined) => {
      if (!v || v.deletedAt) return setMissing(true)
      setBodyType(bodyOf(v))
      setF({ nickname: v.nickname, brand: v.brand, model: v.model, year: String(v.year ?? ''), variant: v.variant, plate: v.plate, vin: v.vin })
    })
  }, [db, id])

  if (missing) return <p className="text-muted">Vehicle not found.</p>
  if (!f) return <p className="text-muted">Loading…</p>
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    const e = validateIdentity(f, new Date().getFullYear() + 1)
    setErrors(e)
    if (Object.keys(e).length) return
    await saveRow<Vehicle>(db, 'vehicles', {
      id: id!, nickname: f.nickname.trim(), brand: f.brand.trim(), model: f.model.trim(), year: Number(f.year),
      variant: f.variant.trim(), plate: f.plate.trim(), vin: f.vin.trim(), bodyType,
    }, user.id)
    requestSync()
    router.push('/vehicles')
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }} noValidate>
      <h1 className="font-display text-2xl font-bold tracking-tight">Edit vehicle</h1>
      <Chips label="Vehicle type" value={bodyType} options={BODY_TYPES} onChange={setBodyType} />
      <Field label="Nickname" value={f.nickname} onChange={set('nickname')} error={errors.nickname} />
      <Field label="Brand" value={f.brand} onChange={set('brand')} error={errors.brand} />
      <Field label="Model" value={f.model} onChange={set('model')} error={errors.model} />
      <Field label="Year" inputMode="numeric" value={f.year} onChange={set('year')} error={errors.year} />
      <Field label="Variant (optional)" value={f.variant} onChange={set('variant')} />
      <Field label="Plate (optional)" value={f.plate} onChange={set('plate')} />
      <Field label="VIN (optional)" value={f.vin} onChange={set('vin')} />
      <Button type="submit">Save</Button>
    </form>
  )
}

export default function EditVehicle() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Edit /></Suspense>
}
