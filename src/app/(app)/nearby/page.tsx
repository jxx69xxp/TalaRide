'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Field } from '@/components/ui/Field'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { getSupabase } from '@/lib/supabase/browser'
import { directionsUrl, resultsLabel, type ShopCandidate } from '@/lib/places/map'
import { saveNearbyShop } from '@/features/shops/actions'

type Last = { at: string; results: ShopCandidate[] }
type Pt = { lat: number; lng: number }
const KEY = 'nearby:last'
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const

const locate = (): Promise<Pt | null> =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 60000 })
  })

export default function Nearby() {
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const [online, setOnline] = useState(true)
  const [q, setQ] = useState('')
  const [pt, setPt] = useState<Pt | null>(null)
  const [last, setLast] = useState<Last | null>(null)
  const [live, setLive] = useState(false) // results on screen came from this session's search
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const embedKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    sync()
    addEventListener('online', sync); addEventListener('offline', sync)
    void db.table('meta').get(KEY).then((r: { v: Last } | undefined) => r && setLast(r.v))
    return () => { removeEventListener('online', sync); removeEventListener('offline', sync) }
  }, [db])

  const search = async () => {
    if (busy) return
    setBusy(true)
    setMsg(null)
    try {
      let at = pt
      if (!at) {
        at = await locate()
        setPt(at)
        if (!at && !q.trim()) return setMsg('Could not get your location. Allow location access, or type a place or shop name to search.')
        if (!at) setMsg('Could not get your location, so results are not limited to near you.')
      }
      const token = (await getSupabase().auth.getSession()).data.session?.access_token
      if (!token) return setMsg(user.local ? 'Nearby search needs an account. Sign in from Settings to use it.' : 'Sign in again to search.')
      const params = new URLSearchParams()
      if (at) { params.set('lat', String(at.lat)); params.set('lng', String(at.lng)) }
      if (q.trim()) params.set('q', q.trim())
      const res = await fetch(`/api/places?${params}`, { headers: { Authorization: `Bearer ${token}` } })
      if (res.status === 503) return setMsg('Nearby search is not set up yet.')
      if (!res.ok) return setMsg('Search failed. Try again in a moment.')
      const { results } = (await res.json()) as { results: ShopCandidate[] }
      const next = { at: new Date().toISOString(), results }
      await db.table('meta').put({ k: KEY, v: next })
      setLast(next)
      setLive(true)
    } catch {
      setMsg('Search failed. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const save = async (c: ShopCandidate) => {
    if (saving) return
    setSaving(true)
    setMsg(null)
    try {
      router.push(`/shops/detail?id=${encodeURIComponent(await saveNearbyShop(db, user.id, c))}`)
    } catch (e) {
      setMsg(`Could not save: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Find nearby shops</h1>
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void search() }}>
        <Field label="Place or shop name (optional)" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" disabled={busy || !online}>{busy ? 'Searching…' : 'Search near me'}</Button>
      </form>
      {!online && <p className="text-sm text-muted">You are offline. Search needs a connection.</p>}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      {embedKey && online && (
        <iframe
          title="Map of car repair shops"
          className="h-64 w-full rounded-card border border-border"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          src={`https://www.google.com/maps/embed/v1/search?key=${encodeURIComponent(embedKey)}&q=car+repair${pt ? `&center=${pt.lat},${pt.lng}` : ''}&zoom=14`}
        />
      )}
      {last && resultsLabel(online, live, last.at) && <p className="text-sm text-muted">{resultsLabel(online, live, last.at)}</p>}
      {last?.results.map((c) => (
        <Card key={c.placeId} className="flex flex-col gap-1">
          <p className="font-medium">{c.name}</p>
          <p className="text-sm text-muted">{[c.address, c.rating != null && `${c.rating}★`, live && online && c.openNow != null && (c.openNow ? 'Open now' : 'Closed')].filter(Boolean).join(' · ')}</p>
          <div className="flex gap-2">
            <Button disabled={saving} onClick={() => void save(c)}>Save to my shops</Button>
            <a className="flex min-h-tap items-center px-2 text-primary" href={directionsUrl(c.lat, c.lng)} {...ext}>Directions</a>
          </div>
        </Card>
      ))}
    </div>
  )
}
