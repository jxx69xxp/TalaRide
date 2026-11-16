'use client'
import { useEffect, useState } from 'react'
import { getSupabase } from '@/lib/supabase/browser'
import { Button } from '@/components/ui/Button'
import {
  currentPushSubscription, deviceLabel, pushSupport, subscribePush, unsubscribePush, type PushSupport,
} from '@/lib/push/support'
import { IosInstallGuide } from './IosInstallGuide'

export function EnablePush() {
  const [support, setSupport] = useState<PushSupport | null>(null)
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
    const s = pushSupport(navigator.userAgent, standalone, 'PushManager' in window, navigator.maxTouchPoints)
    setSupport(s)
    if (s === 'supported') currentPushSubscription().then((sub) => setOn(!!sub)).catch(() => {})
  }, [])

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await fn()
      setOn(!!(await currentPushSubscription()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!support) return null
  if (support === 'needs_install') return <IosInstallGuide />
  if (support === 'ios_too_old') return <IosInstallGuide tooOld />
  if (support === 'unsupported') return <p className="text-muted">This browser can&apos;t receive notifications.</p>
  return (
    <div className="flex flex-col gap-2">
      {on ? (
        <>
          <p>Notifications are on for this device</p>
          <Button variant="secondary" disabled={busy} onClick={() => void run(() => unsubscribePush(getSupabase()))}>Turn off on this device</Button>
        </>
      ) : (
        <Button disabled={busy} onClick={() => void run(() => subscribePush(getSupabase(), deviceLabel(navigator.userAgent)))}>Enable notifications on this device</Button>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  )
}
