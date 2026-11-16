import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

// Loads public/sw.js with fake service-worker globals and returns its fetch handler.
const loadSw = (cached: Response | undefined, fetchImpl: () => Promise<Response>) => {
  const handlers: Record<string, (e: any) => void> = {}
  const cache = { put: vi.fn(async () => {}), match: vi.fn(async () => undefined), add: vi.fn(async () => {}) }
  const ctx = {
    self: { addEventListener: (t: string, h: (e: any) => void) => { handlers[t] = h }, registration: {}, clients: {} },
    caches: { open: async () => cache, match: vi.fn(async () => cached), keys: async () => [] },
    fetch: fetchImpl, location: { origin: 'https://app.test' }, URL, Response, Promise, setTimeout, clearTimeout, console,
  }
  runInNewContext(readFileSync('public/sw.js', 'utf8'), ctx)
  return { fetch: handlers.fetch, ctx }
}
const navigate = (handler: (e: any) => void) => {
  let responded: Promise<Response> | undefined
  const waits: Promise<unknown>[] = []
  handler({
    request: { method: 'GET', url: 'https://app.test/history?x=1', mode: 'navigate' },
    respondWith: (p: Promise<Response>) => { responded = p },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  })
  return { responded: responded!, waits }
}

describe('sw.js navigation', () => {
  it('serves the cached page after ~3 s on a hanging network, and keeps fetching in the background', async () => {
    vi.useFakeTimers()
    try {
      let finish!: (r: Response) => void
      const { fetch } = loadSw(new Response('cached'), () => new Promise((r) => { finish = r }))
      const { responded, waits } = navigate(fetch)
      await vi.advanceTimersByTimeAsync(3000)
      expect(await (await responded).text()).toBe('cached')
      expect(waits).toHaveLength(1)
      finish(new Response('fresh', { headers: { 'content-type': 'text/plain' } }))
      await waits[0]
    } finally {
      vi.useRealTimers()
    }
  })

  it('serves the offline page on timeout when the page is not cached', async () => {
    vi.useFakeTimers()
    try {
      const { fetch } = loadSw(undefined, () => new Promise(() => {}))
      const { responded } = navigate(fetch)
      await vi.advanceTimersByTimeAsync(3000)
      const res = await responded
      expect(res.status).toBe(503)
      expect(await res.text()).toContain("You're offline")
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses the network response when it is fast', async () => {
    const { fetch } = loadSw(new Response('cached'), async () => new Response('fresh', { headers: { 'content-type': 'text/plain' } }))
    expect(await (await navigate(fetch).responded).text()).toBe('fresh')
  })
})
