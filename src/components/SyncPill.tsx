'use client'
import Link from 'next/link'
import { syncNow, useSyncStatus } from '@/lib/sync/engine'
import { useUser } from '@/components/UserDbProvider'

const pill = 'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[11px] font-semibold uppercase tracking-wide'
const dot = (c: string, pulse = false) => <span aria-hidden className={`size-2 rounded-full ${c} ${pulse ? 'animate-pulse' : ''}`} />

/** Header status pill: synced, staged changes, offline, error, conflicts or phone-only. Tap to sync now. */
export function SyncPill() {
  const { online, workOffline, pending, lastSyncAt, error, conflicts } = useSyncStatus()
  const { local } = useUser()
  if (local) return <Link href="/sign-in" className={`${pill} border-border bg-surface-high text-muted`}>{dot('bg-muted')}Phone only</Link>
  if (conflicts > 0)
    return <Link href="/conflicts" className={`${pill} border-danger-border bg-danger-bg text-danger`}>{dot('bg-danger')}{conflicts} to review</Link>
  const offline = workOffline || !online
  const label = offline ? (pending > 0 ? `Offline · ${pending} staged` : 'Offline')
    : error ? 'Sync error' : pending > 0 ? `${pending} staged` : lastSyncAt ? 'Synced' : 'Not synced'
  const tone = error && !offline ? 'border-danger-border bg-danger-bg text-danger'
    : offline || pending > 0 ? 'border-accent-border bg-accent-bg text-warn' : 'border-ok-border bg-ok-bg text-ok'
  const color = error && !offline ? 'bg-danger' : offline || pending > 0 ? 'bg-accent' : 'bg-ok'
  const title = error ?? (lastSyncAt ? `Last synced ${new Date(lastSyncAt).toLocaleString()}` : undefined)
  return (
    <button type="button" onClick={() => void syncNow()} title={title} aria-label={`${label}. Tap to sync now.`} className={`${pill} ${tone}`}>
      {dot(color, offline || pending > 0)}{label}
    </button>
  )
}
