// Hand-written service worker. Bump VERSION to invalidate old caches.
const VERSION = 'v1'
const CACHE = `talaride-${VERSION}`
const SHELL = ['/', '/sign-in', '/manifest.webmanifest']

// Cache a page and the /_next/static assets it references, so the shell boots offline.
const cachePage = async (cache, req) => {
  const res = await fetch(req)
  if (!res.ok) return res
  await cache.put(req, res.clone())
  const html = res.headers.get('content-type')?.includes('text/html') ? await res.clone().text() : ''
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? [])]
  await Promise.all(assets.map((a) => cache.match(a).then((hit) => hit || cache.add(a).catch(() => {}))))
  return res
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => cachePage(c, u)))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return

  if (req.mode === 'navigate') {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        try {
          return await cachePage(c, req)
        } catch {
          return (await c.match(req)) || (await c.match('/')) || Response.error()
        }
      }),
    )
  } else if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok) c.put(req, res.clone())
        return res
      }),
    )
  }
})

// Task 13 fills these in.
self.addEventListener('push', () => {})
self.addEventListener('notificationclick', (e) => e.notification.close())
