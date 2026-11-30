import { getUserFromRequest } from '@/lib/supabase/server'
import { mapPlaces } from '@/lib/places/map'

const MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.regularOpeningHours,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.photos'
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const coord = (v: string | null, max: number): number | null | undefined => {
  if (v == null || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null
}

export async function GET(req: Request) {
  if (!(await getUserFromRequest(req))) return json({ error: 'Unauthorized' }, 401)
  const key = process.env.GOOGLE_PLACES_API_KEY
  if (!key) return json({ error: 'Places not configured' }, 503)

  const sp = new URL(req.url).searchParams
  const q = (sp.get('q') ?? '').trim()
  const lat = coord(sp.get('lat'), 90)
  const lng = coord(sp.get('lng'), 180)
  // null = present but invalid; undefined = absent. Coordinates may be absent only when a query is given.
  const hasPoint = typeof lat === 'number' && typeof lng === 'number'
  if (lat === null || lng === null || (lat === undefined) !== (lng === undefined) || (!hasPoint && !q) || q.length > 100)
    return json({ error: 'Invalid parameters' }, 400)

  const circle = hasPoint ? { circle: { center: { latitude: lat, longitude: lng }, radius: 5000 } } : null
  const [url, body] = q
    ? ['places:searchText', { textQuery: q, includedType: 'car_repair', maxResultCount: 20, ...(circle && { locationBias: circle }) }]
    : ['places:searchNearby', { includedTypes: ['car_repair'], maxResultCount: 20, locationRestriction: circle }]
  try {
    const res = await fetch(`https://places.googleapis.com/v1/${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': MASK },
      body: JSON.stringify(body),
    })
    if (!res.ok) return json({ error: 'Places search failed' }, 502)
    return json({ results: mapPlaces(await res.json()) })
  } catch {
    return json({ error: 'Places search failed' }, 502)
  }
}
