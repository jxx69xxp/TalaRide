import type { SupabaseClient } from '@supabase/supabase-js'

export type PushSupport = 'supported' | 'needs_install' | 'ios_too_old' | 'unsupported'
/** Payload the server sends (Task 14) and sw.js shows. */
export type PushPayload = { title: string; body: string; url: string }

export const pushSupport = (ua: string, standalone: boolean, hasPushManager: boolean, maxTouchPoints = 0): PushSupport => {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1) // iPadOS reports as Mac
  if (!ios) return hasPushManager ? 'supported' : 'unsupported'
  const m = ua.match(/OS (\d+)_(\d+)/)
  // iPadOS-as-Mac UAs have no "OS x_y"; those are recent enough to install (16.4+ is the only way they ship push).
  if (m && (+m[1] < 16 || (+m[1] === 16 && +m[2] < 4))) return 'ios_too_old'
  if (!standalone) return 'needs_install'
  return hasPushManager ? 'supported' : 'unsupported'
}

export const urlBase64ToUint8Array = (b64: string): Uint8Array<ArrayBuffer> => {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(s)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export const deviceLabel = (ua: string): string => {
  if (/iPhone|iPod/.test(ua)) return 'iPhone Safari'
  if (/iPad/.test(ua)) return 'iPad Safari'
  if (/Android/.test(ua)) return /Firefox/.test(ua) ? 'Android Firefox' : 'Android Chrome'
  if (/Macintosh/.test(ua)) return /Chrome/.test(ua) ? 'Mac Chrome' : 'Mac Safari'
  return 'This device'
}

// Mirrored in public/sw.js (it can't import TS). Keep the two in sync.
export const safeNotificationUrl = (u: unknown): string =>
  typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') && !u.startsWith('/\\') ? u : '/'

/** This device's push subscription, or null. Uses getRegistration, not .ready, which never settles without a service worker. */
export const currentPushSubscription = async (): Promise<PushSubscription | null> => {
  const reg = await navigator.serviceWorker?.getRegistration()
  return (await reg?.pushManager?.getSubscription()) ?? null
}

/** Call from a click only (iOS requires a user gesture for the permission prompt). */
export const subscribePush = async (supabase: SupabaseClient, label: string): Promise<void> => {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!key) throw new Error("Notifications aren't configured yet.")
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') {
    throw new Error('Notifications are blocked. Allow them for TalaRide in your browser or phone settings, then try again.')
  }
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) })
  const { endpoint, keys } = sub.toJSON()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in.')
  const { error } = await supabase.from('push_subscriptions').upsert(
    { owner_id: user.id, endpoint, p256dh: keys?.p256dh, auth: keys?.auth, device_label: label },
    { onConflict: 'owner_id,endpoint' },
  )
  if (error) {
    await sub.unsubscribe().catch(() => {}) // don't leave a browser sub the server doesn't know about
    throw new Error(error.message)
  }
}

export const unsubscribePush = async (supabase: SupabaseClient): Promise<void> => {
  const sub = await currentPushSubscription()
  if (!sub) return
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in.')
  // Delete the server row first: if this fails the browser sub stays and the user can retry.
  const { error } = await supabase.from('push_subscriptions').delete().eq('owner_id', user.id).eq('endpoint', sub.endpoint)
  if (error) throw new Error(error.message)
  await sub.unsubscribe()
}
