'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/ui/Icon'

const RESEND_AFTER = 42
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const key = 'flex h-12 items-center justify-center rounded-xl bg-surface-high font-display text-lg font-semibold shadow-sm transition-transform active:scale-95 active:bg-primary/20'
const quiet = 'flex h-12 items-center justify-center rounded-xl bg-surface-low text-muted transition-transform active:scale-95'

/** Step 2: six code boxes over one real input (so phone keyboards and code autofill work), plus an on-screen pad. */
export function CodeStep({ email, busy, error, phoneOnlyCount, onVerify, onResend, onChangeEmail, onBack, onOffline }: {
  email: string
  busy: boolean
  error: string | null
  phoneOnlyCount: number
  onVerify: (code: string) => void
  onResend: () => Promise<boolean>
  onChangeEmail: () => void
  onBack: () => void
  onOffline: () => void
}) {
  const [code, setCode] = useState('')
  const [left, setLeft] = useState(RESEND_AFTER)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setLeft((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [left])

  const set = (next: string) => {
    const digits = next.replace(/\D/g, '').slice(0, 6)
    setCode(digits)
    if (digits.length === 6 && !busy) onVerify(digits)
  }
  const paste = async () => {
    try { set(await navigator.clipboard.readText()) } catch { input.current?.focus() }
  }
  const resend = async () => {
    if (await onResend()) {
      setCode('')
      setLeft(RESEND_AFTER)
    }
  }

  return (
    <div className="flex select-none flex-col">
      <div className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-surface-high px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name="lock" className="size-5 animate-pulse text-ok" />
          <div className="flex min-w-0 flex-col">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ok">In-App Secure Session</span>
            <span className="truncate text-xs text-muted">Stay inside the TalaRide app</span>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-ok/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ok">STEP 2 OF 2</span>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); onVerify(code) }}
        className="relative flex flex-col overflow-hidden rounded-xl bg-surface p-4 shadow-md">
        <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/80 via-primary to-amber-400" />
        <div className="mt-1 flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              <Icon name="mail" className="size-4" /> Email Code
            </span>
            <span className="flex items-center gap-1 rounded-full bg-surface-low px-2 py-0.5">
              <span className="size-1.5 animate-ping rounded-full bg-ok" />
              <span className="font-mono text-[10px] font-bold text-muted">CODE SENT</span>
            </span>
          </div>
          <h2 className="text-[26px] font-semibold leading-8 tracking-tight">Enter 6-Digit Code</h2>
          <p className="leading-relaxed text-muted">
            We sent a temporary verification code to{' '}
            <span className="font-semibold text-text underline decoration-primary/40 underline-offset-2">{email}</span>
          </p>
          <button type="button" onClick={onChangeEmail} className="flex min-h-tap items-center gap-1 self-start font-mono text-[11px] font-semibold text-primary">
            <Icon name="edit" className="size-4" /> Wrong email? Edit address
          </button>
        </div>

        <div className="group relative my-6">
          <input ref={input} id="otp" aria-label="6-digit code" value={code} onChange={(e) => set(e.target.value)}
            inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} autoFocus
            aria-invalid={!!error} aria-describedby={error ? 'otp-err' : undefined}
            className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
          <div aria-hidden className="grid grid-cols-6 gap-2">
            {Array.from({ length: 6 }, (_, i) => {
              const active = i === code.length
              return (
                <div key={i} className={`flex h-14 items-center justify-center rounded-xl font-display text-4xl font-semibold transition-all ${
                  active ? 'scale-105 bg-surface-high shadow-md shadow-primary/20' : 'bg-surface-low shadow-sm'
                } ${!active && i > code.length ? 'opacity-75' : ''} ${error ? 'ring-2 ring-danger' : ''}`}>
                  {code[i] ?? (active ? <span className="h-6 w-0.5 animate-pulse rounded-full bg-primary" /> : <span className="text-muted/50">—</span>)}
                </div>
              )
            })}
          </div>
        </div>
        {error && <p id="otp-err" role="alert" className="-mt-3 mb-3 text-sm text-danger">{error}</p>}

        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-surface-low px-4 py-1">
          <span className="flex items-center gap-1 text-muted" role="status">
            <Icon name="timer" className="size-[18px]" />
            <span className="font-mono text-[11px] font-semibold">
              {left > 0 ? <>Resend code in <strong className="text-text">00:{String(left).padStart(2, '0')}</strong></> : 'Didn’t get it? Check spam.'}
            </span>
          </span>
          <button type="button" onClick={() => void resend()} disabled={left > 0 || busy}
            className="min-h-tap shrink-0 font-mono text-[11px] font-bold uppercase tracking-wider text-primary disabled:text-muted disabled:opacity-50">
            Resend Now
          </button>
        </div>

        <div className="flex flex-col gap-1.5 pt-1" role="group" aria-label="Number pad">
          <div className="grid grid-cols-3 gap-1.5">
            {KEYS.map((k) => <button key={k} type="button" onClick={() => set(code + k)} className={key}>{k}</button>)}
            <button type="button" onClick={() => void paste()} className={quiet}><Icon name="paste" label="Paste from clipboard" /></button>
            <button type="button" onClick={() => set(code + '0')} className={key}>0</button>
            <button type="button" onClick={() => setCode(code.slice(0, -1))} className={quiet}><Icon name="backspace" label="Delete last digit" className="size-[22px]" /></button>
          </div>
        </div>
      </form>

      {phoneOnlyCount > 0 && (
        <div className="mt-4 flex flex-col gap-1 rounded-xl bg-surface p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ok/15 text-ok"><Icon name="bolt" className="size-[18px]" /></span>
            <div className="flex min-w-0 flex-col">
              <span className="font-display text-lg font-semibold">Automatic Record Merge</span>
              <span className="font-mono text-[10px] font-semibold uppercase text-ok">Ready to move {phoneOnlyCount} queued {phoneOnlyCount === 1 ? 'record' : 'records'}</span>
            </div>
          </div>
          <p className="pl-10 text-xs leading-normal text-muted">
            Once verified, the logs saved on this phone (vehicles, odometer readings and services) move into your account and sync to the cloud.
          </p>
          <div className="mt-1 flex items-center justify-between rounded-lg bg-surface-low px-2 py-1">
            <span className="flex items-center gap-1.5">
              <Icon name="storage" className="size-4 text-primary" />
              <span className="font-mono text-[10px] font-bold text-muted">ON THIS PHONE:</span>
              <span className="font-mono text-[10px] font-bold text-primary">{phoneOnlyCount} CHANGES</span>
            </span>
            <span className="rounded-full bg-ok/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-ok">PRESERVED</span>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-2">
        <button type="button" onClick={() => onVerify(code)} disabled={busy || code.length < 6}
          className={`flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-primary px-4 font-display text-lg font-semibold text-primary-text shadow-md transition active:scale-[0.98] disabled:opacity-70 ${code.length === 6 && !busy ? 'ring-2 ring-primary ring-offset-2 ring-offset-bg' : ''}`}>
          {busy ? <><Icon name="sync" className="size-5 animate-spin" /> Verifying…</> : <>Verify &amp; Enter Garage <Icon name="arrow_forward" /></>}
        </button>
        <div className="flex flex-col items-center justify-between gap-1 pt-1 sm:flex-row">
          <button type="button" onClick={onBack} className="flex min-h-tap items-center gap-1 px-2 text-xs text-muted">
            <Icon name="arrow_back" className="size-4" /> Return to Sign In
          </button>
          <button type="button" onClick={onOffline} className="flex min-h-tap items-center gap-1 px-2 font-mono text-[11px] font-semibold text-ok">
            <Icon name="phone" className="size-4" /> Work offline on this phone instead
          </button>
        </div>
      </div>
    </div>
  )
}
