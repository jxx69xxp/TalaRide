'use client'
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import type { Shop } from '@/lib/domain/types'
import { saveShop, validateShop, type ShopInput } from '@/features/shops/actions'

const EMPTY: ShopInput = { name: '', phone: '', messengerUrl: '', address: '', notes: '' }

/** Add (no id) or edit (?id=) form. */
function Form() {
  const id = useSearchParams().get('id') ?? undefined
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const [f, setF] = useState<ShopInput | null>(id ? null : EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof ShopInput, string>>>({})
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (!id) return
    void db.table('shops').get(id).then((s: Shop | undefined) => {
      if (!s || s.deletedAt) return setMissing(true)
      setF({ name: s.name, phone: s.phone, messengerUrl: s.messengerUrl, address: s.address, notes: s.notes })
    })
  }, [db, id])

  if (missing) return <p className="text-muted">Shop not found.</p>
  if (!f) return <p className="text-muted">Loading…</p>
  const set = (k: keyof ShopInput) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    if (busy) return
    const e = validateShop(f)
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    setSaveError(null)
    try {
      const sid = await saveShop(db, user.id, f, id)
      router.push(`/shops/detail?id=${encodeURIComponent(sid)}`)
    } catch (err) {
      setSaveError(`Could not save the shop: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }} noValidate>
      <h1 className="text-xl font-semibold">{id ? 'Edit shop' : 'Add shop'}</h1>
      <Field label="Name" value={f.name} onChange={set('name')} error={errors.name} />
      <Field label="Phone (optional)" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} error={errors.phone} />
      <Field label="Messenger link (optional)" inputMode="url" value={f.messengerUrl} onChange={set('messengerUrl')} error={errors.messengerUrl} />
      <Field label="Address (optional)" value={f.address} onChange={set('address')} />
      <Field label="Notes (optional)" value={f.notes} onChange={set('notes')} />
      {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
      <Button type="submit" disabled={busy}>Save shop</Button>
    </form>
  )
}

export default function NewShop() {
  return <Suspense fallback={<p className="text-muted">Loading…</p>}><Form /></Suspense>
}
