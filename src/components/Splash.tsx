'use client'
import { useState, useSyncExternalStore } from 'react'
import { Icon } from '@/components/ui/Icon'
import { setWorkOffline, isWorkOffline } from '@/lib/sync/engine'
import { version } from '../../package.json'

const subscribe = (l: () => void) => {
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => {
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
  }
}

const noop = () => () => {}
const row = 'flex items-center justify-between gap-2 rounded-lg bg-surface-low px-2.5 py-1.5'

/** Shown while the app opens this phone's records. Progress and steps reflect real start-up state, not a timer. */
export function Splash({ step }: { step: 'session' | 'records' | 'moving' }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
  // Read after hydration (server render has no localStorage); a tap here flips it immediately.
  const stored = useSyncExternalStore(noop, isWorkOffline, () => false)
  const [tapped, setOfflineMode] = useState(false)
  const offlineMode = stored || tapped
  const done = step === 'session' ? 1 : step === 'moving' ? 2 : 3
  const pct = Math.round((done / 4) * 100)

  return (
    <main className="relative mx-auto flex w-full max-w-sm flex-1 select-none flex-col overflow-hidden px-4 py-4" aria-busy="true">
      <div aria-hidden className="pointer-events-none absolute -top-16 left-1/2 -z-10 size-80 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute bottom-10 right-4 -z-10 size-64 rounded-full bg-ok/10 blur-3xl" />

      <div className="mb-6 flex items-center justify-between">
        <span className="flex items-center gap-1 rounded-full bg-surface-low px-3 py-1.5 shadow-sm">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-ok" />
          </span>
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ok">PWA Node Active</span>
        </span>
        <span className="flex items-center gap-1.5 rounded-full bg-surface-high/70 px-3 py-1.5 shadow-sm">
          <Icon name="car" className="size-3.5 text-primary" />
          <span className="font-mono text-[10px] font-bold tracking-tight">PHILIPPINES ED.</span>
        </span>
      </div>

      <div className="my-auto flex flex-col items-center py-2 text-center">
        <div className="relative mb-6">
          <div aria-hidden className="absolute -inset-1.5 animate-pulse rounded-3xl bg-gradient-to-tr from-primary/30 to-primary/10 opacity-80 blur-md" />
          <div className="relative flex size-28 items-center justify-center overflow-hidden rounded-3xl bg-surface p-3.5 shadow-xl">
            <img src="/icons/icon-192.png" alt="" width={84} height={84} className="size-full rounded-2xl object-contain drop-shadow-sm" />
            <span className="absolute bottom-1.5 right-2 flex items-center gap-0.5 rounded-full bg-primary px-1.5 py-0.5 text-primary-text shadow-sm">
              <Icon name="bolt" className="size-2.5" /><span className="font-mono text-[9px] font-bold uppercase tracking-tighter">Live</span>
            </span>
          </div>
        </div>
        <h1 className="mb-1 flex items-center justify-center gap-1.5 text-4xl font-bold tracking-tight">
          Tala<span className="-ml-1.5 text-primary">Ride</span><Icon name="near_me" className="size-5 text-primary" />
        </h1>
        <p className="mb-2 max-w-xs text-sm font-medium text-muted">Personal Vehicle Telemetry &amp; Garage Care</p>
        <span className="inline-flex items-center gap-2 rounded-full bg-surface-high/70 px-3.5 py-1 shadow-sm">
          <Icon name="storage" className="size-3.5 text-primary" />
          <span className="font-mono text-[11px] font-semibold tracking-wide">Installable PWA · Offline Engine</span>
          <Icon name="check_circle" className="size-3.5 text-ok" />
        </span>
      </div>

      <div className="mb-4 flex flex-col rounded-2xl bg-surface p-4 shadow-md">
        <div className="mb-1 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Icon name="sync" className="size-4 animate-spin text-primary" />
            <span className="font-mono text-[11px] font-semibold">{step === 'moving' ? 'MOVING PHONE RECORDS' : 'BOOTING LOCAL TELEMETRY'}</span>
          </span>
          <span className="font-mono text-[10px] font-bold text-primary">{pct}%</span>
        </div>
        <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-surface-high p-0.5" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Starting up">
          <div className="h-full rounded-full bg-primary transition-all duration-300 ease-out" style={{ width: `${pct}%` }} />
        </div>
        <ul className="mb-4 flex flex-col gap-2 font-mono text-[11px] font-semibold">
          <li className={row}>
            <span className="flex items-center gap-2"><Icon name={step === 'session' ? 'sync' : 'check_circle'} className={`size-3.5 ${step === 'session' ? 'animate-spin text-primary' : 'text-ok'}`} />Checking your sign-in...</span>
            <span className={`text-[10px] font-bold ${step === 'session' ? 'text-primary' : 'text-ok'}`}>{step === 'session' ? '…' : 'OK'}</span>
          </li>
          <li className={row}>
            <span className="flex items-center gap-2"><Icon name={online ? 'cloud_done' : 'cloud_off'} className={`size-3.5 ${online ? 'text-ok' : 'text-muted'}`} />Testing network connectivity...</span>
            <span className={`text-[10px] font-bold ${online ? 'text-ok' : 'text-muted'}`}>{online ? 'ONLINE' : 'OFFLINE'}</span>
          </li>
          <li className={row}>
            <span className="flex items-center gap-2"><Icon name="storage" className="size-3.5 animate-pulse text-primary" />
              {step === 'moving' ? 'Moving phone-only records into your account' : 'Opening garage records on this phone'}</span>
            <span className="text-[10px] font-bold text-primary">ARMED</span>
          </li>
        </ul>
        <div className={`mb-2 flex items-center gap-2 rounded-xl px-3 py-2 ${online && !offlineMode ? 'bg-ok/10 text-ok' : 'bg-surface-low text-muted'}`}>
          <Icon name={online && !offlineMode ? 'cloud_done' : 'cloud_off'} className="size-4" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">{offlineMode ? 'ISOLATED OFFLINE MODE' : online ? 'ONLINE MODE DETECTED' : 'OFFLINE MODE DETECTED'}</p>
            <p className="truncate font-mono text-[10px] opacity-80">
              {offlineMode ? 'Sync paused · changes stay on this phone' : online ? 'Cloud sync available · Manila' : 'Changes save on this phone and sync later'}
            </p>
          </div>
        </div>
        <button type="button" disabled={offlineMode} onClick={() => { setWorkOffline(true); setOfflineMode(true) }}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-surface-low text-xs font-semibold shadow-sm transition-colors active:translate-y-0.5 disabled:opacity-70">
          <Icon name={offlineMode ? 'check_circle' : 'cloud_off'} className={`size-4 ${offlineMode ? 'text-ok' : 'text-muted'}`} />
          {offlineMode ? 'Running in Offline Mode' : 'Continue in Isolated Offline Mode'}
        </button>
      </div>

      <footer className="mt-auto pt-1 text-center">
        <p className="mb-1 flex items-center justify-center gap-1.5 font-mono text-[10px] font-bold text-muted">
          <Icon name="near_me" className="size-3 text-primary" /> Version {version} · PH Metric Standards
        </p>
        <p className="font-mono text-[10px] font-medium tracking-tight text-muted/80">Calibrated for Philippine Roads (km · ₱ PHP)</p>
      </footer>
    </main>
  )
}
