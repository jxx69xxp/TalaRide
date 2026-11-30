export type ShopCandidate = {
  placeId: string; name: string; address: string; lat: number; lng: number
  phone: string | null; rating: number | null; openNow: boolean | null
  /** Optional: absent on results cached before these fields existed. */
  ratingCount?: number | null
  /** Places photo resource name (places/…/photos/…), fetched through /api/places/photo. */
  photoName?: string | null
}

/** Map a Google Places (New) response to candidates; places without an id or location are dropped. */
export const mapPlaces = (json: any): ShopCandidate[] =>
  (Array.isArray(json?.places) ? json.places : []).flatMap((p: any): ShopCandidate[] => {
    const { latitude: lat, longitude: lng } = p?.location ?? {}
    if (!p?.id || typeof lat !== 'number' || typeof lng !== 'number') return []
    const open = p.currentOpeningHours?.openNow ?? p.regularOpeningHours?.openNow
    const photo = p.photos?.[0]?.name
    return [{
      placeId: p.id, name: p.displayName?.text ?? '', address: p.formattedAddress ?? '', lat, lng,
      phone: p.nationalPhoneNumber ?? null,
      rating: typeof p.rating === 'number' ? p.rating : null,
      openNow: typeof open === 'boolean' ? open : null,
      ratingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
      photoName: typeof photo === 'string' && PHOTO_NAME.test(photo) ? photo : null,
    }]
  })

/** Valid Places photo resource name; guards the photo proxy against arbitrary paths. */
export const PHOTO_NAME = /^places\/[\w-]+\/photos\/[\w-]+$/

/** Great-circle distance in km. */
export const distanceKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

export const distanceLabel = (km: number): string => (km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`)

export const directionsUrl = (lat: number, lng: number): string =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`

/** Returns the trimmed URL only if it is http(s); anything else (javascript:, data:, garbage) -> null. Use before rendering any href. */
export const safeExternalUrl = (raw: string): string | null => {
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'https:' || u.protocol === 'http:' ? raw.trim() : null
  } catch { return null }
}

/** tel: link keeping only digits, +, - and spaces. */
export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+\- ]/g, '')}`

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })
/** Label above the result list; null when the results are fresh from this session's search. */
/** Short age like "2 hrs ago" for the cached-results banner. */
export const ageLabel = (at: string, now = Date.now()): string => {
  const m = Math.max(0, Math.round((now - new Date(at).getTime()) / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 48 ? `${h} hr${h === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} days ago`
}

export const resultsLabel = (online: boolean, live: boolean, at: string): string | null =>
  !online ? `Results from ${hhmm(at)} (offline)` : live ? null : `Last results from ${hhmm(at)}`
