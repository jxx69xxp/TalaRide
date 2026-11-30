import { getUserFromRequest } from '@/lib/supabase/server'
import { PHOTO_NAME } from '@/lib/places/map'

/**
 * Proxy one Places photo (max 400px wide) so the server key never reaches the browser.
 * Auth required; the client fetches with its bearer token and shows the blob. Cached privately for a week.
 */
export async function GET(req: Request) {
  if (!(await getUserFromRequest(req))) return new Response('Unauthorized', { status: 401 })
  const key = process.env.GOOGLE_PLACES_API_KEY
  if (!key) return new Response('Places not configured', { status: 503 })
  const name = new URL(req.url).searchParams.get('name') ?? ''
  if (!PHOTO_NAME.test(name)) return new Response('Invalid name', { status: 400 })
  try {
    const res = await fetch(`https://places.googleapis.com/v1/${name}/media?maxWidthPx=400`, { headers: { 'X-Goog-Api-Key': key } })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !type.startsWith('image/')) return new Response('Photo unavailable', { status: 502 })
    return new Response(res.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=604800, immutable' } })
  } catch {
    return new Response('Photo unavailable', { status: 502 })
  }
}
