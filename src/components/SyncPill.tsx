'use client'
import Link from 'next/link'
import { syncNow, useSyncStatus } from '@/lib/sync/engine'
import { useUser } from '@/components/UserDbProvider'

const pill = 'inline-flex min-h-tap items-center rounded-full border border-border bg-surface px-3 text-sm'

export function SyncPill() {
  const { online, workOffline, pending, lastSyncAt, error, conflicts } = useSyncStatus()
  const { local } = useUser()
  if (local) return <Link href="/sign-in" className={`${pill} text-muted`}>Phone only · Back up</Link>
  if (conflicts > 0)
    return <Link href="/conflicts" className={`${pill} bg-warn-bg text-warn`}>{conflicts} to review</Link>
  const label = workOffline ? (pending > 0 ? `Offline mode · ${pending} pending` : 'Offline mode') : !online ? 'Offline' : error ? 'Sync error' : pending > 0 ? `${pending} pending`
    : lastSyncAt ? `Synced ${new Date(lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not synced'
  return (
    <button onClick={() => void syncNow()} title={error ?? undefined} className={`${pill} ${error ? 'text-danger' : 'text-muted'}`}>
      {label}
    </button>
  )
}
