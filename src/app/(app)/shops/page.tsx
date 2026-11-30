'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { getSupabase } from '@/lib/supabase/browser'
import type { ServiceEvent, Shop } from '@/lib/domain/types'
import { ageLabel, directionsUrl, distanceKm, distanceLabel, safeExternalUrl, telHref, type ShopCandidate } from '@/lib/places/map'
import { saveNearbyShop } from '@/features/shops/actions'
import { LiveMap, hasMap } from '@/features/shops/LiveMap'
import { PlacePhoto } from '@/features/shops/PlacePhoto'

type Pt = { lat: number; lng: number }
type Last = { at: string; results: ShopCandidate[]; center?: Pt | null; q?: string }
type Chip = 'all' | 'open' | 'moto' | 'oil' | 'tire' | '4x4' | 'saved'
const KEY = 'nearby:last'
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const
const CHIPS: { id: Chip; label: string; q?: string; icon?: IconName }[] = [
  { id: 'all', label: 'All Nearby' },
  { id: 'open', label: 'Open Now', icon: 'check_circle' },
  { id: 'moto', label: 'Motorcycle Service', q: 'motorcycle repair', icon: 'motorcycle' },
  { id: 'oil', label: 'Quick Oil Change', q: 'oil change', icon: 'fuel' },
  { id: '4x4', label: '4x4 & Off-Road', q: '4x4 off road' },
  { id: 'tire', label: 'Tire & Alignment', q: 'tire wheel alignment', icon: 'disc' },
]
const btn = 'flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition active:scale-95'

const locate = (): Promise<Pt | null> =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 60000 })
  })

export default function Shops() {
  const db = useUserDb()
  const user = useUser()
  const router = useRouter()
  const [online, setOnline] = useState(true)
  const [q, setQ] = useState('')
  const [pt, setPt] = useState<Pt | null>(null)
  const [last, setLast] = useState<Last | null | undefined>(undefined)
  const [live, setLive] = useState(false) // results on screen came from this session's search
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [chip, setChip] = useState<Chip | null>(null)
  const [mode, setMode] = useState<'map' | 'list'>('map')

  const saved = useLiveQuery(async () => {
    const shops = ((await db.table('shops').toArray()) as Shop[]).filter((s) => !s.deletedAt).sort((a, b) => a.name.localeCompare(b.name))
    const counts = new Map<string, number>()
    for (const e of (await db.table('service_events').toArray()) as ServiceEvent[])
      if (!e.deletedAt && e.shopId) counts.set(e.shopId, (counts.get(e.shopId) ?? 0) + 1)
    return { shops, counts }
  }, [db])

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    sync()
    addEventListener('online', sync); addEventListener('offline', sync)
    void db.table('meta').get(KEY).then((r: { v: Last } | undefined) => setLast(r?.v ?? null))
    return () => { removeEventListener('online', sync); removeEventListener('offline', sync) }
  }, [db])

  const view: Chip = chip ?? (last === null ? 'saved' : 'all')

  const search = useCallback(async (query: string, relocate = false) => {
    if (busy) return
    setBusy(true)
    setMsg(null)
    try {
      let at = relocate ? null : pt
      if (!at) {
        at = await locate()
        setPt(at)
        if (!at && !query.trim()) return setMsg('Could not get your location. Allow location access, or type a place or shop name to search.')
        if (!at) setMsg('Could not get your location, so results are not limited to near you.')
      }
      const token = (await getSupabase().auth.getSession()).data.session?.access_token
      if (!token) return setMsg(user.local ? 'Nearby search needs an account. Sign in from Settings to use it.' : 'Sign in again to search.')
      const params = new URLSearchParams()
      if (at) { params.set('lat', String(at.lat)); params.set('lng', String(at.lng)) }
      if (query.trim()) params.set('q', query.trim())
      const res = await fetch(`/api/places?${params}`, { headers: { Authorization: `Bearer ${token}` } })
      if (res.status === 503) return setMsg('Nearby search is not set up yet.')
      if (!res.ok) return setMsg('Search failed. Try again in a moment.')
      const { results } = (await res.json()) as { results: ShopCandidate[] }
      const next: Last = { at: new Date().toISOString(), results, center: at, q: query.trim() }
      await db.table('meta').put({ k: KEY, v: next })
      setLast(next)
      setLive(true)
    } catch {
      setMsg('Search failed. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }, [busy, pt, db, user.local])

  const pickChip = (c: (typeof CHIPS)[number] | { id: 'saved' }) => {
    setChip(c.id)
    if (c.id === 'saved' || !online) return
    if (c.id === 'open') { if (!live) void search(q); return }
    const query = 'q' in c && c.q ? c.q : ''
    setQ(query)
    void search(query)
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

  const center = last?.center ?? pt
  const byPlace = useMemo(() => new Map((saved?.shops ?? []).filter((s) => s.googlePlaceId).map((s) => [s.googlePlaceId!, s])), [saved])
  const showOpen = live && online // open-now from an old search would mislead
  const results = useMemo(() => {
    const rs = [...(last?.results ?? [])]
    if (center) rs.sort((a, b) => distanceKm(center, a) - distanceKm(center, b))
    return view === 'open' && showOpen ? rs.filter((r) => r.openNow) : rs
  }, [last, center, view, showOpen])
  const scrollTo = useCallback((placeId: string) => document.getElementById(`shop-${placeId}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }), [])

  return (
    <div className="flex flex-col gap-4">
      {last && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-accent-border bg-accent-bg px-3 py-2 shadow-sm">
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden className={`size-2 shrink-0 rounded-full bg-accent ${online ? '' : 'animate-pulse'}`} />
            <span className="truncate font-mono text-[11px] font-semibold uppercase tracking-wider text-warn">
              {live ? 'Fresh results' : `Cached ${ageLabel(last.at)}`}{online ? '' : ' · Offline'}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-warn">{last.results.length} shops cached</span>
            <button type="button" onClick={() => void search(q)} disabled={busy || !online} aria-label="Refresh results"
              className="flex size-11 items-center justify-center rounded-lg text-primary disabled:opacity-40">
              <Icon name="sync" className={`size-4 ${busy ? 'animate-spin' : ''}`} />
            </button>
          </span>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); setChip(null); void search(q) }}>
          <label className="flex min-h-12 flex-1 items-center rounded-xl border border-border bg-surface px-3 shadow-sm focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
            <Icon name="search" className="mr-2 size-5 text-muted" />
            <span className="sr-only">Search shops</span>
            <input value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
              placeholder="Search auto repair, motorcycle shops, parts…" className="w-full bg-transparent text-text outline-none placeholder:text-muted/70" />
          </label>
          <button type="button" onClick={() => { setChip(null); void search(q, true) }} disabled={busy || !online} aria-label="Search near my current location"
            className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-primary shadow-sm active:scale-95 disabled:opacity-40">
            <Icon name="my_location" className="size-[22px]" />
          </button>
        </form>
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="flex min-w-0 items-center gap-1.5 text-muted">
            <Icon name="near_me" className="size-4 shrink-0 text-primary" />
            <span className="truncate font-mono text-[11px]">
              {last?.q ? <>Search: <strong className="text-text">{last.q}</strong></> : center ? <>Near <strong className="text-text">your location</strong> · 5 km radius</> : 'Location not set'}
            </span>
          </span>
          {view !== 'saved' && (
            <div role="group" aria-label="View" className="flex shrink-0 items-center rounded-lg bg-surface-high p-0.5 shadow-sm">
              {(['map', 'list'] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                  className={`flex min-h-tap items-center gap-1 rounded-md px-2.5 font-display text-xs ${mode === m ? 'bg-primary text-primary-text' : 'text-muted'}`}>
                  <Icon name={m === 'map' ? 'map' : 'list'} className="size-3.5" />{m === 'map' ? 'Map' : 'List'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none]">
        {CHIPS.map((c) => (
          <button key={c.id} type="button" aria-pressed={view === c.id} onClick={() => pickChip(c)} disabled={(busy && view !== c.id) || (c.id === 'open' && !online)}
            className={`flex min-h-tap shrink-0 items-center gap-1 rounded-full px-3.5 font-display text-xs shadow-sm transition ${view === c.id ? 'bg-inverse text-inverse-text' : 'border border-border bg-surface text-muted'}`}>
            {c.icon && <Icon name={c.icon} className="size-3.5" />}{c.label}{c.id === 'all' && last ? ` (${last.results.length})` : ''}
          </button>
        ))}
        <button type="button" aria-pressed={view === 'saved'} onClick={() => pickChip({ id: 'saved' })}
          className={`flex min-h-tap shrink-0 items-center gap-1 rounded-full px-3.5 font-display text-xs shadow-sm ${view === 'saved' ? 'bg-inverse text-inverse-text' : 'border border-border bg-surface text-muted'}`}>
          <Icon name="bookmark" className="size-3.5" />My Shops{saved ? ` (${saved.shops.length})` : ''}
        </button>
      </div>

      {!online && view !== 'saved' && <p className="text-sm text-muted">You are offline. Showing your last results; search needs a connection.</p>}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}

      {view === 'saved' ? (
        <SavedList shops={saved?.shops} counts={saved?.counts} />
      ) : (
        <>
          {mode === 'map' && online && hasMap && (
            <LiveMap center={center ?? null} results={results} onPick={scrollTo}
              className="h-[270px] w-full overflow-hidden rounded-2xl border border-border bg-surface-high shadow-md" />
          )}
          <div className="flex items-center justify-between pt-1">
            <span className="flex items-baseline gap-2">
              <h1 className="font-display text-lg font-bold tracking-tight">Nearby Workshops</h1>
              {center && <span className="font-mono text-[10px] font-medium text-muted">Ranked by proximity</span>}
            </span>
            {last && <span className="font-mono text-[11px] font-bold text-primary">{results.length} of {last.results.length}</span>}
          </div>
          {last === null && !busy && (
            <button type="button" onClick={() => void search(q)} disabled={!online}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-text shadow-sm disabled:opacity-50">
              <Icon name="search" className="size-5" /> Search near me
            </button>
          )}
          {busy && <p className="text-sm text-muted" role="status">Searching…</p>}
          {last && results.length === 0 && !busy && (
            <p className="rounded-2xl border border-border bg-surface p-6 text-center text-muted">
              {view === 'open' ? 'None of these shops are open right now.' : 'No shops found here. Try another search.'}
            </p>
          )}
          <div className={mode === 'map' ? '-mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-2 [scrollbar-width:none]' : 'flex flex-col gap-4'}>
            {results.map((c) => {
              const mine = byPlace.get(c.placeId)
              const phone = mine?.phone || c.phone
              const messenger = mine?.messengerUrl ? safeExternalUrl(mine.messengerUrl) : null
              const logged = mine ? saved?.counts.get(mine.id) ?? 0 : 0
              return (
                <article key={c.placeId} id={`shop-${c.placeId}`}
                  className={`flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-sm ${mode === 'map' ? 'w-[304px] shrink-0 snap-center' : 'w-full'}`}>
                  <div className="relative h-32 w-full">
                    <PlacePhoto name={c.photoName} className="size-full" />
                    {showOpen && c.openNow != null && (
                      <span className={`absolute left-2.5 top-2.5 flex items-center gap-1 rounded-full px-2 py-0.5 font-display text-[11px] font-bold shadow-sm ${c.openNow ? 'bg-ok-bg text-ok' : 'bg-surface text-muted'}`}>
                        {c.openNow && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-ok" />}{c.openNow ? 'Open Now' : 'Closed'}
                      </span>
                    )}
                    {c.rating != null && (
                      <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-inverse/85 px-2 py-0.5 font-mono text-[11px] text-inverse-text backdrop-blur-sm">
                        <Icon name="star" className="size-3.5 text-accent" />{c.rating.toFixed(1)}{c.ratingCount ? ` (${c.ratingCount})` : ''}
                      </span>
                    )}
                    {mine && (
                      <span className="absolute bottom-2 left-2.5 flex items-center gap-1 rounded-md bg-ok-bg px-2 py-0.5 font-display text-[11px] font-semibold text-ok shadow-sm">
                        <Icon name="bookmark" className="size-3.5" />{logged ? `Saved · ${logged} service${logged === 1 ? '' : 's'} logged` : 'Saved in My Shops'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                    <div>
                      <h3 className="line-clamp-1 font-display text-lg font-bold leading-snug">{c.name}</h3>
                      <p className="mt-1 flex items-start gap-1 text-xs text-muted">
                        <Icon name="location" className="mt-px size-[15px] shrink-0" />
                        <span>{center && <span className="font-medium text-text">{distanceLabel(distanceKm(center, c))}</span>}{center && c.address ? ' · ' : ''}{c.address}</span>
                      </p>
                    </div>
                    <div className={`grid gap-1.5 ${messenger ? 'grid-cols-3' : phone ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      {phone && <a className={`${btn} bg-surface-high`} href={telHref(phone)}><Icon name="call" className="size-4 text-primary" />Call</a>}
                      {messenger && <a className={`${btn} bg-surface-high`} href={messenger} {...ext}><Icon name="chat" className="size-4 text-ok" />Chat</a>}
                      {!messenger && (mine
                        ? <Link className={`${btn} bg-surface-high`} href={`/shops/detail?id=${encodeURIComponent(mine.id)}`}><Icon name="history" className="size-4 text-primary" />View Log</Link>
                        : <button type="button" className={`${btn} bg-surface-high`} disabled={saving} onClick={() => void save(c)}><Icon name="bookmark" className="size-4 text-primary" />Save Shop</button>)}
                      <a className={`${btn} bg-primary text-primary-text shadow-sm`} href={directionsUrl(c.lat, c.lng)} {...ext}><Icon name="directions" className="size-4" />Route</a>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function SavedList({ shops, counts }: { shops?: Shop[]; counts?: Map<string, number> }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-lg font-bold tracking-tight">My Shops</h1>
        <Link href="/shops/new" className="flex min-h-tap items-center gap-1 font-semibold text-primary"><Icon name="add_circle" className="size-5" />Add Shop</Link>
      </div>
      {!shops && <p className="text-muted">Loading…</p>}
      {shops?.length === 0 && (
        <p className="rounded-2xl border border-border bg-surface p-6 text-center text-muted">
          No saved shops yet. Add the shops and mechanics you use, or save one from a nearby search.
        </p>
      )}
      {shops?.map((s) => {
        const messenger = s.messengerUrl ? safeExternalUrl(s.messengerUrl) : null
        const logged = counts?.get(s.id) ?? 0
        return (
          <article key={s.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 shadow-sm">
            <Link href={`/shops/detail?id=${encodeURIComponent(s.id)}`} className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block truncate font-display text-lg font-bold">{s.name}</span>
                {s.address && <span className="block truncate text-xs text-muted">{s.address}</span>}
              </span>
              <span className="shrink-0 rounded-full border border-border bg-surface-high px-2 py-0.5 font-mono text-[10px] font-semibold text-muted">
                {logged} service{logged === 1 ? '' : 's'}
              </span>
            </Link>
            {(s.phone || messenger || (s.lat != null && s.lng != null)) && (
              <div className="grid grid-cols-3 gap-1.5">
                {s.phone && <a className={`${btn} bg-surface-high`} href={telHref(s.phone)}><Icon name="call" className="size-4 text-primary" />Call</a>}
                {messenger && <a className={`${btn} bg-surface-high`} href={messenger} {...ext}><Icon name="chat" className="size-4 text-ok" />Chat</a>}
                {s.lat != null && s.lng != null && <a className={`${btn} bg-primary text-primary-text`} href={directionsUrl(s.lat, s.lng)} {...ext}><Icon name="directions" className="size-4" />Route</a>}
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
