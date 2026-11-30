// Hand-written service worker. Bump VERSION to invalidate old caches.
const VERSION = 'v12'
const CACHE = `talaride-${VERSION}`
const NAV_TIMEOUT_MS = 3000
// Every static app route. Pages use no dynamic segments (search params instead), so each later task
// that adds a page MUST append its route here, or it won't be available offline.
const ROUTES = ['/', '/sign-in', '/settings', '/conflicts', '/vehicles', '/vehicles/new', '/vehicles/edit', '/mileage', '/checklist', '/service', '/service/new', '/service/detail', '/history', '/parts', '/parts/detail', '/schedule', '/shops', '/shops/new', '/shops/detail', '/nearby']
const SHELL = [...ROUTES, '/manifest.webmanifest']

const OFFLINE_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font-family:system-ui;padding:2rem"><h1>You're offline</h1><p>You're offline and this page hasn't been saved yet.</p></body>`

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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('talaride-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return

  if (req.mode === 'navigate') {
    // Network first, but on a weak signal don't hang: after NAV_TIMEOUT_MS serve the cached page.
    // The network fetch keeps running in the background and refreshes the cache for next time.
    const net = caches.open(CACHE).then((c) => cachePage(c, req))
    e.waitUntil(net.catch(() => {}))
    e.respondWith((async () => {
      const timeout = new Promise((r) => setTimeout(() => r(null), NAV_TIMEOUT_MS))
      const res = await Promise.race([net, timeout]).catch(() => null)
      if (res) return res
      return (await caches.match(req, { cacheName: CACHE, ignoreSearch: true })) ||
        new Response(OFFLINE_HTML, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })
    })())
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

// Mirrors safeNotificationUrl in src/lib/push/support.ts (unit-tested there). Keep in sync.
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') && !u.startsWith('/\\') ? u : '/')

self.addEventListener('push', (e) => {
  let p = {}
  try { p = e.data.json() } catch {}
  const title = typeof p.title === 'string' && p.title ? p.title : 'TalaRide: service reminder'
  const body = typeof p.body === 'string' ? p.body : ''
  e.waitUntil(self.registration.showNotification(title, {
    body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: safeUrl(p.url) },
  }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = safeUrl(e.notification.data && e.notification.data.url)
  e.waitUntil((async () => {
    try {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const target = new URL(url, self.location.origin).href
      const same = list.filter((c) => new URL(c.url).origin === self.location.origin)
      const exact = same.find((c) => c.url === target)
      if (exact) return void (await exact.focus())
      if (same[0]) {
        const c = (await same[0].focus()) || same[0]
        return void (await c.navigate(url)) // throws if unsupported (older iOS) or uncontrolled
      }
    } catch {}
    await self.clients.openWindow(url)
  })())
})
