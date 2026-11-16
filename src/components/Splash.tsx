'use client'
import { useSyncExternalStore } from 'react'
import { Icon } from '@/components/ui/Icon'

const subscribe = (l: () => void) => {
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => {
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
  }
}

/** Shown while the app opens this phone's records. Steps reflect real state, not a timer. */
export function Splash({ step }: { step: 'session' | 'records' | 'moving' }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
  const steps = [
    { label: 'Checking your sign-in', done: step !== 'session' },
    ...(step === 'moving' ? [{ label: 'Moving phone-only records into your account', done: false }] : []),
    { label: 'Opening records on this phone', done: false },
  ]
  return (
    <main className="relative mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 overflow-hidden p-4" aria-busy="true">
      <div aria-hidden className="pointer-events-none absolute -top-16 left-1/2 -z-10 size-80 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
      <div className="flex flex-col items-center gap-2 text-center">
        <img src="/icons/icon-192.png" alt="" width={112} height={112} className="rounded-3xl shadow-xl" />
        <h1 className="mt-4 text-4xl font-bold">Tala<span className="text-primary">Ride</span></h1>
        <p className="text-muted">Car maintenance, service history and shops</p>
      </div>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4 shadow-md">
        <div className="flex items-center gap-2 font-mono text-sm font-semibold uppercase tracking-wide">
          <Icon name="sync" className="size-4 animate-spin text-primary" /> Starting up
        </div>
        <ul className="flex flex-col gap-2 text-sm">
          {steps.map((s) => (
            <li key={s.label} className="flex items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2">
              <span>{s.label}</span>
              <span className={`font-mono text-xs font-bold ${s.done ? 'text-ok' : 'text-primary'}`}>{s.done ? 'OK' : '…'}</span>
            </li>
          ))}
        </ul>
        <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${online ? 'bg-ok/10 text-ok' : 'bg-surface-low text-muted'}`}>
          <Icon name={online ? 'cloud_done' : 'cloud_off'} className="size-5" />
          {online ? 'Online: your records will sync' : 'Offline: you can keep working, changes sync later'}
        </div>
      </div>
    </main>
  )
}
