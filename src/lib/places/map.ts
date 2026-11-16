export type ShopCandidate = {
  placeId: string; name: string; address: string; lat: number; lng: number
  phone: string | null; rating: number | null; openNow: boolean | null
}

/** Map a Google Places (New) response to candidates; places without an id or location are dropped. */
export const mapPlaces = (json: any): ShopCandidate[] =>
  (Array.isArray(json?.places) ? json.places : []).flatMap((p: any): ShopCandidate[] => {
    const { latitude: lat, longitude: lng } = p?.location ?? {}
    if (!p?.id || typeof lat !== 'number' || typeof lng !== 'number') return []
    return [{
      placeId: p.id, name: p.displayName?.text ?? '', address: p.formattedAddress ?? '', lat, lng,
      phone: p.nationalPhoneNumber ?? null,
      rating: typeof p.rating === 'number' ? p.rating : null,
      openNow: typeof p.regularOpeningHours?.openNow === 'boolean' ? p.regularOpeningHours.openNow : null,
    }]
  })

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
export const resultsLabel = (online: boolean, live: boolean, at: string): string | null =>
  !online ? `Results from ${hhmm(at)} (offline)` : live ? null : `Last results from ${hhmm(at)}`
