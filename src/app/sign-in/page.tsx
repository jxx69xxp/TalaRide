'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { getSupabase } from '@/lib/supabase/browser'
import { getLocalUserId, startLocalMode } from '@/lib/local/localMode'
import { openUserDb } from '@/lib/local/db'
import { Icon, type IconName } from '@/components/ui/Icon'
import { CodeStep } from './CodeStep'

type Tab = 'signin' | 'create'

const subscribeOnline = (l: () => void) => {
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => {
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
  }
}

/** Supabase's own wording for the common failures, in plain words. */
const friendly = (msg: string) =>
  /provider is not enabled|Unsupported provider/i.test(msg) ? 'That sign-in option isn\'t set up yet. Use your email instead.'
    : /Invalid login credentials/i.test(msg) ? 'Wrong email or password. No password yet? Sign in with an email code, then set one in Settings.'
    : /expired|invalid/i.test(msg) && /token|otp/i.test(msg) ? 'That code is wrong or has expired. Check it, or resend a new one.'
    : /fetch|network/i.test(msg) ? 'No connection. Connect to the internet to sign in, or keep using the app without an account.'
    : msg

/** Design input: filled, borderless, leading icon; label row with an optional right-side tag. */
function InputRow({ icon, label, tag, labelIcon, id, trailing, ...props }: React.InputHTMLAttributes<HTMLInputElement> & {
  icon: IconName; label: string; id: string; tag?: React.ReactNode; labelIcon?: IconName; trailing?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="flex items-center gap-1 font-mono text-[11px] font-bold uppercase tracking-wider">
          {labelIcon && <Icon name={labelIcon} className="size-3.5 text-primary" />}{label}
        </label>
        {tag}
      </div>
      <div className="relative flex items-center">
        <Icon name={icon} className="pointer-events-none absolute left-3.5 size-5 text-muted" />
        <input id={id} {...props}
          className="h-12 w-full rounded-xl border border-border-strong bg-surface pl-11 pr-11 text-text shadow-sm outline-none transition placeholder:text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/25" />
        {trailing}
      </div>
    </div>
  )
}

const GoogleLogo = () => (
  <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden>
    <path d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" fill="#4285F4" />
    <path d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" fill="#34A853" />
    <path d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" fill="#FBBC05" />
    <path d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" fill="#EA4335" />
  </svg>
)
const AppleLogo = () => (
  <svg viewBox="0 0 170 170" className="size-5 shrink-0 fill-current" aria-hidden>
    <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.16-1.9-14.42-6.08-3.69-3.08-7.7-7.98-12.04-14.7-6.22-9.69-11.11-20.73-14.67-33.12-3.56-12.4-5.34-24.08-5.34-35.05 0-14.43 3.6-26.6 10.8-36.5 7.2-9.91 16.48-14.97 27.84-15.19 4.35 0 9.28 1.15 14.79 3.44 5.51 2.3 9.4 3.48 11.66 3.56 2.05 0 6.08-1.29 12.09-3.87 6-2.58 11.09-3.69 15.26-3.32 12.04.87 21.6 5.56 28.67 14.07-10.74 6.52-16 15.66-15.77 27.42.23 9.38 3.79 17.26 10.68 23.63 6.89 6.37 15.13 9.92 24.71 10.66-2.05 6.08-4.57 12.03-7.57 17.85zM119.22 33.15c0-6.9 2.52-13.62 7.56-20.15 5.04-6.53 11.23-10.97 18.57-13.32.74 7.37-1.34 14.48-6.24 21.33-4.9 6.85-11.53 11.25-19.89 13.2-.21-.36-.0-.36 0-1.06z" />
  </svg>
)

export default function SignIn() {
  const router = useRouter()
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
  const [tab, setTab] = useState<Tab>('signin')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [hasLocal, setHasLocal] = useState(false)
  const [phoneOnlyCount, setPhoneOnlyCount] = useState(0)
  const [forgot, setForgot] = useState(false)
  const [oauthError, setOauthError] = useState<string | null>(null)

  useEffect(() => {
    // Deferred a tick: reads browser-only state (URL, localStorage) after hydration, then sets state.
    const t = setTimeout(boot)
    return () => clearTimeout(t)
    function boot() {
    const auth = getSupabase().auth
    const url = new URL(window.location.href)
    const oauthError = url.searchParams.get('error_description')
    const oauthCode = url.searchParams.get('code')
    if (oauthError) setError(friendly(oauthError))
    if (oauthCode) {
      // Back from Google/Apple: finish the sign-in this browser started.
      setBusy(true)
      void auth.exchangeCodeForSession(oauthCode).then(({ error }) => {
        if (error) { setBusy(false); setError(friendly(error.message)); router.replace('/sign-in') }
        else router.replace('/')
      })
      return
    }
    void auth.getSession().then(({ data }) => data.session && router.replace('/'))
    const localId = getLocalUserId()
    if (localId) {
      setHasLocal(true)
      const db = openUserDb(localId)
      void db.outbox.count().then(setPhoneOnlyCount).finally(() => db.close())
    }
    }
  }, [router])

  const sendCode = async (): Promise<boolean> => {
    setBusy(true)
    setError(null)
    const { error } = await getSupabase().auth.signInWithOtp({
      email, options: { shouldCreateUser: true, ...(tab === 'create' && name.trim() && { data: { name: name.trim() } }) },
    })
    setBusy(false)
    if (error) { setError(friendly(error.message)); return false }
    setSent(true)
    return true
  }

  const verify = async (code: string) => {
    setBusy(true)
    setError(null)
    const { error } = await getSupabase().auth.verifyOtp({ email, token: code, type: 'email' })
    if (error) { setBusy(false); return setError(friendly(error.message)) }
    router.replace('/')
  }

  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await getSupabase().auth.signInWithPassword({ email, password })
    if (error) { setBusy(false); return setError(friendly(error.message)) }
    router.replace('/')
  }

  const oauth = async (provider: 'google' | 'apple') => {
    setOauthError(null)
    // Auth's public settings say which providers are on; an unset one would otherwise land on a raw error page.
    const enabled = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
    }).then((r) => r.json()).then((j) => !!j?.external?.[provider]).catch(() => null)
    if (enabled === null) return setOauthError(friendly('network'))
    if (!enabled) return setOauthError(friendly('provider is not enabled'))
    const { data, error } = await getSupabase().auth.signInWithOAuth({
      provider, options: { redirectTo: `${window.location.origin}/sign-in`, skipBrowserRedirect: true },
    })
    if (error) return setOauthError(friendly(error.message))
    window.location.assign(data.url)
  }

  const useWithoutAccount = () => {
    startLocalMode()
    router.replace('/')
  }

  const [showPw, setShowPw] = useState(false)
  const creating = tab === 'create'
  const backToSignIn = () => { setSent(false); setError(null) }

  const header = (
    <header className="sticky top-0 z-50 -mx-4 bg-bg/80 px-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-xl">
      <div className="flex h-16 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {hasLocal || sent ? (
            hasLocal && !sent
              ? <Link href="/" className="-ml-2 flex size-11 items-center justify-center rounded-lg active:scale-95"><Icon name="arrow_back" label="Go back" className="size-6" /></Link>
              : <button type="button" onClick={backToSignIn} className="-ml-2 flex size-11 items-center justify-center rounded-lg active:scale-95"><Icon name="arrow_back" label="Go back" className="size-6" /></button>
          ) : null}
          <span className="flex items-center gap-1">
            <img src="/icons/icon-192.png" alt="" width={32} height={32} className="rounded-lg" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">TalaRide</span>
          </span>
        </div>
        <h1 className="min-w-0 flex-1 truncate px-1 text-center font-display text-base font-semibold min-[400px]:text-lg">
          {sent ? 'Otp Verification' : creating ? 'Driver Registration' : 'Sign In'}
        </h1>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-text"><Icon name="person" className="size-[18px]" /></span>
      </div>
    </header>
  )

  if (sent) {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col px-4 pb-6">
        {header}
        <div className="pt-4">
          <CodeStep email={email} busy={busy} error={error} phoneOnlyCount={phoneOnlyCount}
            onVerify={(c) => void verify(c)} onResend={sendCode} onChangeEmail={backToSignIn}
            onBack={backToSignIn} onOffline={useWithoutAccount} />
        </div>
      </main>
    )
  }

  const statusBanner = (
    <div role="status" className={`rounded-xl px-4 py-2 shadow-sm ${online ? 'bg-ok/10' : 'bg-surface-low'}`}>
      <div className="flex items-start gap-2">
        <span className="relative mt-1 flex size-2.5 shrink-0">
          {online && <span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-75" />}
          <span className={`relative inline-flex size-2.5 rounded-full ${online ? 'bg-ok' : 'bg-muted'}`} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${online ? 'text-ok' : 'text-muted'}`}>
              {online ? (creating ? 'Online · Cloud Registration' : 'Online Sync Active') : 'Offline'}
            </p>
            <span className="rounded-full bg-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-ok">{online ? 'CLOUD SYNC' : 'LOCAL ONLY'}</span>
          </div>
          <p className="mt-0.5 text-xs leading-snug text-muted">
            {online ? 'Connect your account to enable multi-device sync, cloud backups, and automated maintenance alerts.'
              : 'You need a connection to sign in. You can still use TalaRide on this phone without an account.'}
          </p>
        </div>
      </div>
    </div>
  )

  const oauthButtons = (
    <div className="flex flex-col gap-2.5">
      <div className="my-1 flex items-center gap-2">
        <span className="h-px flex-1 bg-surface-high" />
        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-muted">Instant Driver Auth</span>
        <span className="h-px flex-1 bg-surface-high" />
      </div>
      <button type="button" onClick={() => void oauth('google')}
        className="flex min-h-12 items-center justify-center gap-3 rounded-xl bg-surface px-4 font-semibold shadow-sm transition active:scale-[0.99]">
        <GoogleLogo /> Continue with Google
      </button>
      <button type="button" onClick={() => void oauth('apple')}
        className="flex min-h-12 items-center justify-center gap-3 rounded-xl bg-surface px-4 font-semibold shadow-sm transition active:scale-[0.99]">
        <AppleLogo /> Continue with Apple
      </button>
      {oauthError && <p role="alert" className="text-sm text-danger">{oauthError}</p>}
    </div>
  )

  if (creating) {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-4 px-4 pb-10">
        {header}
        <div className="pt-2">{statusBanner}</div>
        <div>
          <span className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wide text-primary shadow-sm">
            <Icon name="shield" className="size-4" /> Driver Cloud Pass
          </span>
          <h2 className="mb-1 text-[26px] font-semibold leading-8 tracking-tight">Create TalaRide Account</h2>
          <p className="leading-relaxed text-muted">Sync your fleet, get timely PMS push notifications, and back up your lifetime parts history.</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void sendCode() }} className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 rounded-xl bg-surface p-4 shadow-sm">
            <InputRow id="name" icon="person" label="Driver Name / Nickname" autoComplete="name" required placeholder="e.g., Juan dela Cruz"
              tag={<span className="font-mono text-[10px] font-bold text-primary">REQUIRED</span>}
              value={name} onChange={(e) => setName(e.target.value)} />
            <div className="flex flex-col gap-1.5">
              <InputRow id="email" icon="mail" label="Email Address" type="email" autoComplete="email" required placeholder="juan@talaride.ph"
                tag={<span className="font-mono text-[10px] font-bold text-primary">FOR OTP AUTH</span>}
                value={email} onChange={(e) => setEmail(e.target.value)} />
              <p className="flex items-start gap-2 rounded-lg bg-surface-low p-2.5 text-xs leading-tight text-muted">
                <Icon name="info" className="mt-px size-4 text-primary" /> Used for 6-digit OTP verification &amp; PMS fallback alerts. No spam.
              </p>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex flex-col gap-2 pt-1">
            <button type="submit" disabled={busy}
              className="flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3 font-display text-base font-semibold text-primary-text shadow-md transition active:scale-[0.98] disabled:opacity-60">
              {busy ? 'Sending code…' : 'Create Account & Get 6-Digit Code'} <Icon name="arrow_forward" />
            </button>
            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted">
              <Icon name="lock" className="size-3.5" /> Zero ads. Your records stay yours.
            </p>
          </div>
        </form>

        {oauthButtons}

        <div className="relative my-2 flex items-center justify-center">
          <span className="h-px w-full bg-surface-high" />
          <span className="absolute bg-bg px-3 font-mono text-[10px] font-semibold uppercase tracking-widest text-muted">Or choose resilience</span>
        </div>
        <div className="rounded-xl bg-surface p-4 shadow-sm">
          <div className="flex items-start gap-2">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-high shadow-inner"><Icon name="cloud_off" className="size-6" /></span>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="font-display text-lg font-semibold">Driver Privacy &amp; Air-Gap Mode</h3>
                <span className="rounded bg-surface-high px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider">Local</span>
              </div>
              <p className="mt-1 leading-relaxed text-muted">Prefer not to create an account? You can use TalaRide completely offline on this phone. Sign in later to back it up.</p>
              <button type="button" onClick={useWithoutAccount}
                className="mt-4 flex w-full items-center justify-between rounded-lg bg-surface-low px-4 py-3 font-semibold transition active:scale-[0.98]">
                <span className="flex items-center gap-2"><Icon name="storage" className="size-[18px] text-muted" />Continue Without Account (Local Mode)</span>
                <Icon name="chevron_right" className="size-[18px] text-muted" />
              </button>
            </div>
          </div>
        </div>
        <p className="mt-2 pb-4 text-center text-muted">
          Already have a driver account?{' '}
          <button type="button" onClick={() => { setTab('signin'); setError(null) }} className="min-h-tap font-semibold text-primary underline underline-offset-4">Sign In</button>
        </p>
      </main>
    )
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col px-4 pb-8">
      {header}
      <div className="mb-4 pt-2">{statusBanner}</div>

      <button type="button" onClick={useWithoutAccount}
        className="mb-6 flex items-center justify-between rounded-xl bg-surface-low px-4 py-2.5 text-left shadow-sm transition">
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-high text-muted"><Icon name="cloud_off" className="size-[18px]" /></span>
          <span className="truncate text-xs">{hasLocal ? 'Not ready to sign in?' : 'No internet or prefer staying local?'}</span>
        </span>
        <span className="ml-2 shrink-0 font-mono text-[11px] font-bold text-primary">{hasLocal ? 'Back to the App →' : 'Local Offline Mode →'}</span>
      </button>

      <div className="mb-6 flex flex-col items-center text-center">
        <div className="relative mb-2 flex size-16 items-center justify-center rounded-2xl bg-surface p-2 shadow-md">
          <img src="/icons/icon-192.png" alt="" width={48} height={48} className="size-full rounded-xl object-contain" />
          <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full bg-ok text-white shadow-sm"><Icon name="bolt" className="size-3" /></span>
        </div>
        <h2 className="text-[26px] font-semibold leading-8 tracking-tight">{hasLocal ? 'Back Up Your Garage' : 'Welcome back, Driver'}</h2>
        <p className="mt-1 max-w-xs text-sm text-muted">
          {hasLocal ? 'Sign in or create an account. Everything on this phone moves into it.' : 'Access your vehicle garage, service logs, and maintenance alerts.'}
        </p>
      </div>

      <div role="tablist" aria-label="Sign in or create account" className="mb-6 grid grid-cols-2 rounded-xl bg-surface-high/60 p-1 shadow-sm">
        {([['signin', 'Sign In', 'login'], ['create', 'Create Account', 'person_add']] as const).map(([t, label, icon]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setError(null) }}
            className={`flex min-h-tap items-center justify-center gap-1.5 rounded-lg px-3 font-mono text-[11px] font-bold transition ${tab === t ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`}>
            <Icon name={icon} className="size-4" /> {label}
          </button>
        ))}
      </div>

      <div className="mb-6 rounded-2xl bg-surface p-6 shadow-md">
        <form onSubmit={(e) => { e.preventDefault(); void sendCode() }} className="mb-6 flex flex-col gap-2">
          <InputRow id="email" icon="mail" labelIcon="car" label="Driver Email Address" type="email" autoComplete="email" required
            placeholder="driver@example.ph" value={email} onChange={(e) => setEmail(e.target.value)}
            tag={<span className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">PASSWORDLESS OTP</span>} />
          <p className="mb-2 flex items-start gap-2 rounded-xl bg-surface-low p-2.5 text-xs leading-snug text-muted">
            <Icon name="phone" className="mt-px size-[18px] text-primary" />
            We&apos;ll send a 6-digit verification code to your email. Works seamlessly with the installed app (no broken redirect links).
          </p>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" disabled={busy}
            className="flex min-h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3 text-[15px] font-bold text-primary-text shadow-md transition active:scale-[0.99] disabled:opacity-60">
            {busy ? 'Sending code…' : 'Send 6-Digit Verification Code'} <Icon name="arrow_forward" />
          </button>
        </form>

        <details className="group -mx-6 -mb-6 rounded-b-2xl bg-surface-low/50 px-6 pb-1 pt-4">
          <summary className="flex min-h-tap cursor-pointer list-none select-none items-center justify-between text-muted">
            <span className="flex items-center gap-2 font-mono text-[11px] font-semibold"><Icon name="key" className="size-4" /> Or sign in with password</span>
            <Icon name="expand_more" className="size-[18px] transition group-open:rotate-180" />
          </summary>
          <form onSubmit={(e) => void withPassword(e)} className="flex flex-col gap-2 pb-2 pt-2">
            <InputRow id="password" icon="lock" label="Garage Password" type={showPw ? 'text' : 'password'} autoComplete="current-password" required
              placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)}
              tag={<button type="button" onClick={() => setForgot((f) => !f)} className="min-h-tap font-mono text-[10px] font-bold text-primary">Forgot Password?</button>}
              trailing={
                <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-1 flex size-10 items-center justify-center text-muted">
                  <Icon name={showPw ? 'visibility_off' : 'visibility'} label={showPw ? 'Hide password' : 'Show password'} className="size-5" />
                </button>
              } />
            {forgot && (
              <p className="rounded-xl bg-surface p-3 text-sm text-muted">Sign in with an email code above, then set a new password in Settings.</p>
            )}
            <button type="submit" disabled={busy || !email}
              className="flex min-h-tap items-center justify-center gap-1.5 rounded-xl bg-inverse font-bold text-inverse-text shadow-sm transition active:scale-[0.99] disabled:opacity-60">
              Authenticate via Password <Icon name="lock_open" className="size-4" />
            </button>
          </form>
        </details>
      </div>

      <div className="mb-6">{oauthButtons}</div>

      <div className="mb-6 rounded-2xl bg-surface-low p-4 shadow-sm">
        <div className="flex items-start gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary"><Icon name="shield" className="size-[18px]" /></span>
          <div>
            <p className="font-mono text-[11px] font-bold">Local-First Architecture Shield</p>
            <p className="mt-0.5 text-xs leading-snug text-muted">
              Your phone&apos;s built-in database keeps your <strong className="text-text">service logs</strong> safe on-device even if your network disconnects or your sign-in expires.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2 text-center">
        <p className="flex items-center gap-2 text-xs text-muted">
          New to TalaRide?
          <button type="button" onClick={() => { setTab('create'); setError(null) }} className="min-h-tap font-mono text-[11px] font-bold text-primary">Create Driver Account</button>
        </p>
        {!hasLocal && (
          <button type="button" onClick={useWithoutAccount} className="flex min-h-tap items-center gap-1.5 rounded-xl px-4 font-mono text-[11px] font-semibold text-muted">
            <Icon name="power" className="size-4" /> Skip for now (Local-only mode)
          </button>
        )}
      </div>
    </main>
  )
}
