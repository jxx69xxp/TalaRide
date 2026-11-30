'use client'
import { useEffect, useRef, useState } from 'react'
import type { ShopCandidate } from '@/lib/places/map'

type Pt = { lat: number; lng: number }
const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY
const EMBED_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loader: Promise<any> | null = null
/** Load the Maps JavaScript API once per page. */
const loadMaps = (key: string) => (loader ??= new Promise((resolve, reject) => {
  const w = window as unknown as Record<string, unknown>
  w.__talarideMaps = () => resolve((w.google as { maps: unknown }).maps)
  const s = document.createElement('script')
  s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&callback=__talarideMaps`
  s.async = true
  s.onerror = () => { loader = null; reject(new Error('Map failed to load')) }
  document.head.appendChild(s)
}))

/**
 * Interactive map with a pin per result (Maps JavaScript API, browser key restricted by referrer).
 * Without that key it falls back to the free Maps Embed search view; without either, nothing renders.
 */
export function LiveMap({ center, results, onPick, className = '' }: {
  center: Pt | null; results: ShopCandidate[]; onPick: (placeId: string) => void; className?: string
}) {
  const el = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const pick = useRef(onPick)
  useEffect(() => { pick.current = onPick }, [onPick])

  // One google.maps.Map for the component's lifetime; props only move the center and swap the markers.
  type Gm = { setMap: (m: null) => void }
  const mapRef = useRef<any>(null) // eslint-disable-line @typescript-eslint/no-explicit-any
  const markers = useRef<Gm[]>([])
  const clear = () => { markers.current.forEach((m) => m.setMap(null)); markers.current = [] }

  useEffect(() => {
    if (!KEY || !el.current) return
    let cancelled = false
    loadMaps(KEY).then((maps) => {
      if (cancelled || !el.current) return
      const start = center ?? (results[0] && { lat: results[0].lat, lng: results[0].lng }) ?? { lat: 14.5995, lng: 120.9842 }
      mapRef.current ??= new maps.Map(el.current, { center: start, zoom: 14, disableDefaultUI: true, zoomControl: true, clickableIcons: false })
      const map = mapRef.current
      map.setCenter(start)
      clear()
      const css = getComputedStyle(document.documentElement)
      const bounds = new maps.LatLngBounds()
      if (center) {
        markers.current.push(new maps.Marker({ map, position: center, title: 'You',
          icon: { path: maps.SymbolPath.CIRCLE, scale: 8, fillColor: css.getPropertyValue('--primary').trim(), fillOpacity: 1,
            strokeColor: css.getPropertyValue('--surface').trim(), strokeWeight: 2 } }))
        bounds.extend(center)
      }
      for (const r of results) {
        const m = new maps.Marker({ map, position: { lat: r.lat, lng: r.lng }, title: r.name, label: r.name.slice(0, 1).toUpperCase() })
        m.addListener('click', () => pick.current(r.placeId))
        markers.current.push(m)
        bounds.extend({ lat: r.lat, lng: r.lng })
      }
      if (results.length) map.fitBounds(bounds, 40)
    }).catch(() => !cancelled && setFailed(true))
    return () => { cancelled = true }
  }, [center, results])
  useEffect(() => clear, [])

  if (KEY && !failed) return <div ref={el} role="region" aria-label="Map of nearby shops" className={className} />
  if (!EMBED_KEY) return null
  return (
    <iframe title="Map of car repair shops" className={className} loading="lazy" referrerPolicy="no-referrer-when-downgrade"
      src={`https://www.google.com/maps/embed/v1/search?key=${encodeURIComponent(EMBED_KEY)}&q=car+repair${center ? `&center=${center.lat},${center.lng}` : ''}&zoom=14`} />
  )
}

export const hasMap = Boolean(KEY || EMBED_KEY)
