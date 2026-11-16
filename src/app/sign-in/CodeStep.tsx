'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/ui/Icon'

const RESEND_AFTER = 60
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/** Step 2: six code boxes over one real input (so phone keyboards and code autofill work), plus an on-screen pad. */
export function CodeStep({ email, busy, error, phoneOnlyCount, onVerify, onResend, onChangeEmail }: {
  email: string
  busy: boolean
  error: string | null
  phoneOnlyCount: number
  onVerify: (code: string) => void
  onResend: () => Promise<boolean>
  onChangeEmail: () => void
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
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-low px-4 py-2">
        <span className="flex items-center gap-2 text-sm text-muted">
          <Icon name="lock" className="size-5 text-ok" /> Stay in the app while you check your email
        </span>
        <span className="shrink-0 rounded-full bg-ok/10 px-2 py-0.5 font-mono text-xs font-bold text-ok">STEP 2 OF 2</span>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); onVerify(code) }}
        className="relative flex flex-col gap-4 overflow-hidden rounded-2xl bg-surface p-5 shadow-md">
        <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-primary/70 to-amber-400" />
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-1 font-mono text-xs font-bold uppercase tracking-wider text-primary">
            <Icon name="mail" className="size-4" /> Code sent
          </span>
          <h2 className="text-2xl font-semibold">Enter 6-digit code</h2>
          <p className="text-muted">We sent a code to <span className="font-semibold text-text">{email}</span></p>
          <button type="button" onClick={onChangeEmail} className="flex min-h-tap items-center gap-1 self-start font-semibold text-primary">
            <Icon name="edit" className="size-4" /> Wrong email? Change it
          </button>
        </div>

        <div className="group relative">
          <input ref={input} id="otp" aria-label="6-digit code" value={code} onChange={(e) => set(e.target.value)}
            inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} autoFocus
            aria-invalid={!!error} aria-describedby={error ? 'otp-err' : undefined}
            className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0" />
          <div aria-hidden className="grid grid-cols-6 gap-2">
            {Array.from({ length: 6 }, (_, i) => {
              const active = i === Math.min(code.length, 5)
              return (
                <div key={i} className={`flex h-14 items-center justify-center rounded-xl bg-surface-low font-mono text-3xl font-bold shadow-sm transition ${active ? 'group-focus-within:ring-2 group-focus-within:ring-primary' : ''} ${error ? 'ring-2 ring-danger' : ''}`}>
                  {code[i] ?? (active ? <span className="h-6 w-0.5 animate-pulse rounded-full bg-primary" /> : <span className="text-border">–</span>)}
                </div>
              )
            })}
          </div>
        </div>
        {error && <p id="otp-err" role="alert" className="-mt-2 text-sm text-danger">{error}</p>}

        <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-low px-4 py-1 text-sm">
          <span className="text-muted" role="status">
            {left > 0 ? <>Resend code in <strong className="font-mono text-text">0:{String(left).padStart(2, '0')}</strong></> : 'No email? Check spam, or resend.'}
          </span>
          <button type="button" onClick={() => void resend()} disabled={left > 0 || busy}
            className="min-h-tap shrink-0 font-semibold uppercase tracking-wide text-primary disabled:text-muted disabled:opacity-60">
            Resend
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Number pad">
          {KEYS.map((k) => (
            <button key={k} type="button" onClick={() => set(code + k)}
              className="h-12 rounded-xl bg-surface-low text-xl font-semibold shadow-sm active:scale-95 active:bg-primary/15">{k}</button>
          ))}
          <button type="button" onClick={() => void paste()} className="flex h-12 items-center justify-center rounded-xl text-muted active:scale-95">
            <Icon name="paste" label="Paste code" />
          </button>
          <button type="button" onClick={() => set(code + '0')}
            className="h-12 rounded-xl bg-surface-low text-xl font-semibold shadow-sm active:scale-95 active:bg-primary/15">0</button>
          <button type="button" onClick={() => setCode(code.slice(0, -1))} className="flex h-12 items-center justify-center rounded-xl text-muted active:scale-95">
            <Icon name="backspace" label="Delete last digit" />
          </button>
        </div>

        <button type="submit" disabled={busy || code.length < 6}
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-lg font-semibold text-primary-text shadow-md disabled:opacity-60">
          {busy ? 'Checking…' : 'Verify and continue'} <Icon name="arrow_forward" />
        </button>
      </form>

      {phoneOnlyCount > 0 && (
        <div className="flex flex-col gap-1 rounded-2xl bg-surface p-4 shadow-sm">
          <span className="flex items-center gap-2 font-semibold"><Icon name="sync" className="size-5 text-ok" /> Your phone-only records come with you</span>
          <p className="text-sm text-muted">
            {phoneOnlyCount} {phoneOnlyCount === 1 ? 'change' : 'changes'} saved on this phone will move into your account and upload once you&apos;re in.
          </p>
        </div>
      )}
    </div>
  )
}
