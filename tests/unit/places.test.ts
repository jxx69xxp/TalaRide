import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { directionsUrl, mapPlaces, resultsLabel, safeExternalUrl, telHref } from '@/lib/places/map'
import { openUserDb, type TalaDb } from '@/lib/local/repo'
import { saveNearbyShop } from '@/features/shops/actions'

vi.mock('@/lib/supabase/server', () => ({ getUserFromRequest: vi.fn() }))
import { getUserFromRequest } from '@/lib/supabase/server'
import { GET } from '@/app/api/places/route'

const user = getUserFromRequest as unknown as ReturnType<typeof vi.fn>
const req = (qs: string) => new Request(`http://x/api/places?${qs}`, { headers: { authorization: 'Bearer t' } })
const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'SECRETKEY')
  user.mockResolvedValue({ id: 'u1', email: 'a@b.c' })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.regularOpeningHours,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.photos'

describe('GET /api/places', () => {
  it('401 without a user, no Google call', async () => {
    user.mockResolvedValue(null)
    const res = await GET(req('lat=14.5&lng=121'))
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('503 when key missing', async () => {
    vi.stubEnv('GOOGLE_PLACES_API_KEY', '')
    const res = await GET(req('lat=14.5&lng=121'))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Places not configured' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each(['lat=abc&lng=121', 'lat=91&lng=121', 'lat=14&lng=181', 'lat=14', '', 'q=x&lat=999&lng=1'])('400 for %s', async (qs) => {
    expect((await GET(req(qs))).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('400 for q over 100 chars', async () => {
    expect((await GET(req(`lat=14&lng=121&q=${'a'.repeat(101)}`))).status).toBe(400)
  })
  it('nearby: exact body, mask and key header', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ places: [{ id: 'p1', displayName: { text: 'Shop' }, location: { latitude: 1, longitude: 2 } }] })))
    const res = await GET(req('lat=14.5&lng=121'))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect((await res.json()).results[0]).toMatchObject({ placeId: 'p1', name: 'Shop' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://places.googleapis.com/v1/places:searchNearby')
    expect(init.method).toBe('POST')
    expect(init.headers['X-Goog-Api-Key']).toBe('SECRETKEY')
    expect(init.headers['X-Goog-FieldMask']).toBe(MASK)
    expect(JSON.parse(init.body)).toEqual({
      includedTypes: ['car_repair'], maxResultCount: 20,
      locationRestriction: { circle: { center: { latitude: 14.5, longitude: 121 }, radius: 5000 } },
    })
  })
  it('text search with q and bias', async () => {
    fetchMock.mockResolvedValue(new Response('{}'))
    const res = await GET(req('lat=14.5&lng=121&q=%20brakes%20'))
    expect((await res.json()).results).toEqual([])
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText')
    expect(JSON.parse(init.body)).toEqual({
      textQuery: 'brakes', includedType: 'car_repair', maxResultCount: 20,
      locationBias: { circle: { center: { latitude: 14.5, longitude: 121 }, radius: 5000 } },
    })
  })
  it('text search without coordinates has no bias', async () => {
    fetchMock.mockResolvedValue(new Response('{}'))
    expect((await GET(req('q=cebu'))).status).toBe(200)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ textQuery: 'cebu', includedType: 'car_repair', maxResultCount: 20 })
  })
  it('502 generic on Google error, key not leaked', async () => {
    fetchMock.mockResolvedValue(new Response('boom SECRETKEY', { status: 403 }))
    const res = await GET(req('lat=14.5&lng=121'))
    expect(res.status).toBe(502)
    expect(JSON.stringify(await res.json())).not.toContain('SECRETKEY')
  })
  it('502 when fetch throws', async () => {
    fetchMock.mockRejectedValue(new Error('net'))
    expect((await GET(req('lat=14.5&lng=121'))).status).toBe(502)
  })
})

describe('mapPlaces', () => {
  it('maps full and sparse places', () => {
    const out = mapPlaces({ places: [
      { id: 'a', displayName: { text: 'A' }, formattedAddress: 'addr', location: { latitude: 1, longitude: 2 }, nationalPhoneNumber: '02 1234', regularOpeningHours: { openNow: true }, rating: 4.5 },
      { id: 'b', displayName: { text: 'B' }, location: { latitude: 3, longitude: 4 } },
    ] })
    expect(out[0]).toEqual({ placeId: 'a', name: 'A', address: 'addr', lat: 1, lng: 2, phone: '02 1234', rating: 4.5, openNow: true, ratingCount: null, photoName: null })
    expect(out[1]).toEqual({ placeId: 'b', name: 'B', address: '', lat: 3, lng: 4, phone: null, rating: null, openNow: null, ratingCount: null, photoName: null })
  })
  it('handles empty', () => { expect(mapPlaces({})).toEqual([]); expect(mapPlaces(null)).toEqual([]) })
})

describe('urls', () => {
  it('directionsUrl', () => expect(directionsUrl(14.5, 121)).toBe('https://www.google.com/maps/dir/?api=1&destination=14.5,121'))
  it('safeExternalUrl', () => {
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
    expect(safeExternalUrl('data:text/html,x')).toBeNull()
    expect(safeExternalUrl('not a url')).toBeNull()
    expect(safeExternalUrl('https://m.me/x')).toBe('https://m.me/x')
    expect(safeExternalUrl('http://m.me/x')).toBe('http://m.me/x')
    expect(safeExternalUrl('  https://m.me/x ')).toBe('https://m.me/x')
  })
  it('telHref strips unsafe chars', () => expect(telHref('+63 (2) 8123-4567;x')).toBe('tel:+63 2 8123-4567'))
})

describe('resultsLabel', () => {
  const at = '2026-01-01T06:02:00Z'
  it('offline / cached online / live', () => {
    expect(resultsLabel(false, true, at)).toMatch(/^Results from .+ \(offline\)$/)
    expect(resultsLabel(true, false, at)).toMatch(/^Last results from /)
    expect(resultsLabel(true, false, at)).not.toMatch(/offline/)
    expect(resultsLabel(true, true, at)).toBeNull()
  })
})

describe('saveNearbyShop', () => {
  let db: TalaDb
  let name = ''
  beforeEach(() => { name = `p${Math.random()}`; db = openUserDb(name) })
  afterEach(async () => { db.close(); await Dexie.delete(`talaride_${name}`) })
  const cand = { placeId: 'g1', name: 'Shop', address: 'addr', lat: 1, lng: 2, phone: '0917', rating: null, openNow: null }

  it('creates once with a stable id, converging on repeat', async () => {
    const a = await saveNearbyShop(db, 'u1', cand)
    const b = await saveNearbyShop(db, 'u1', cand)
    expect(b).toBe(a)
    const rows: any[] = await db.table('shops').toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'Shop', phone: '0917', googlePlaceId: 'g1', lat: 1, lng: 2 })
  })
  it('returns an existing live shop with that place id instead of duplicating', async () => {
    await db.table('shops').put({ id: 'mine', ownerId: 'u1', name: 'Mine', googlePlaceId: 'g1', deletedAt: null })
    expect(await saveNearbyShop(db, 'u1', cand)).toBe('mine')
    expect(await db.table('shops').count()).toBe(1)
  })
  it('revive keeps owner notes and messenger', async () => {
    await db.table('shops').put({ id: await (await import('@/lib/local/ids')).stableId('u1', 'place:g1'), ownerId: 'u1', name: 'Old', notes: 'my mechanic', messengerUrl: 'https://m.me/x', googlePlaceId: 'g1', deletedAt: 'x', version: 1 })
    const id = await saveNearbyShop(db, 'u1', cand)
    const r: any = await db.table('shops').get(id)
    expect(r).toMatchObject({ name: 'Shop', notes: 'my mechanic', messengerUrl: 'https://m.me/x', deletedAt: null })
  })
  it('re-saving after soft delete revives the same id', async () => {
    const a = await saveNearbyShop(db, 'u1', cand)
    await db.table('shops').update(a, { deletedAt: 'x' })
    expect(await saveNearbyShop(db, 'u1', cand)).toBe(a)
    expect(((await db.table('shops').get(a)) as any).deletedAt).toBeNull()
  })
})

describe('places extras', () => {
  it('maps rating count, current open-now and a valid first photo name', async () => {
    const { mapPlaces } = await import('@/lib/places/map')
    const [a, b] = mapPlaces({ places: [
      { id: 'a', location: { latitude: 1, longitude: 2 }, userRatingCount: 142, currentOpeningHours: { openNow: false }, regularOpeningHours: { openNow: true },
        photos: [{ name: 'places/abc/photos/xyz' }] },
      { id: 'b', location: { latitude: 1, longitude: 2 }, photos: [{ name: '../../etc' }] },
    ] })
    expect(a).toMatchObject({ ratingCount: 142, openNow: false, photoName: 'places/abc/photos/xyz' })
    expect(b.photoName).toBeNull()
  })
  it('distance and age labels', async () => {
    const { distanceKm, distanceLabel, ageLabel } = await import('@/lib/places/map')
    expect(distanceKm({ lat: 14.5, lng: 121 }, { lat: 14.5, lng: 121 })).toBe(0)
    expect(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.19, 1)
    expect(distanceLabel(0.85)).toBe('850 m away')
    expect(distanceLabel(1.23)).toBe('1.2 km away')
    const now = Date.parse('2026-11-16T12:00:00Z')
    expect(ageLabel('2026-11-16T10:00:00Z', now)).toBe('2 hrs ago')
    expect(ageLabel('2026-11-16T11:59:40Z', now)).toBe('just now')
  })
})

describe('GET /api/places/photo', () => {
  const preq = (qs: string) => new Request(`http://x/api/places/photo?${qs}`, { headers: { authorization: 'Bearer t' } })
  it('401 without a user; 400 on a bad name; no Google call', async () => {
    const { GET: PHOTO } = await import('@/app/api/places/photo/route')
    user.mockResolvedValue(null)
    expect((await PHOTO(preq('name=places/a/photos/b'))).status).toBe(401)
    user.mockResolvedValue({ id: 'u1', email: 'a@b.c' })
    expect((await PHOTO(preq('name=https://evil.example/x'))).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('proxies the image with the server key in a header, never the URL', async () => {
    const { GET: PHOTO } = await import('@/app/api/places/photo/route')
    fetchMock.mockResolvedValue(new Response('img', { headers: { 'content-type': 'image/jpeg' } }))
    const res = await PHOTO(preq('name=places/a/photos/b'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://places.googleapis.com/v1/places/a/photos/b/media?maxWidthPx=400')
    expect(url).not.toContain('SECRETKEY')
    expect(init.headers['X-Goog-Api-Key']).toBe('SECRETKEY')
  })
})
