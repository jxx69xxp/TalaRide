const bytes = (uuid: string) => Uint8Array.from(uuid.replace(/-/g, '').match(/../g)!.map((h) => parseInt(h, 16)))

/** Deterministic UUID v5-style id from a namespace uuid (ownerId) and a key, so devices derive the same id offline. */
export const stableId = async (ownerId: string, key: string): Promise<string> => {
  const ns = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(ownerId) ? bytes(ownerId) : new TextEncoder().encode(ownerId)
  const name = new TextEncoder().encode(key)
  const buf = new Uint8Array(ns.length + name.length)
  buf.set(ns); buf.set(name, ns.length)
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', buf)).slice(0, 16)
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = [...h].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}
