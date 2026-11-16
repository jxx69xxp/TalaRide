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

function InputRow({ icon, label, id, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { icon: IconName; label: string; id: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-mono text-xs font-bold uppercase tracking-wider">{label}</label>
      <div className="relative flex items-center">
        <Icon name={icon} className="pointer-events-none absolute left-3.5 size-5 text-muted" />
        <input id={id} {...props}
          className="min-h-12 w-full rounded-xl border border-border bg-surface-low pl-11 pr-4 text-text placeholder:text-muted/70" />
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

  const header = (
    <header className="sticky top-0 z-10 -mx-4 mb-2 flex h-16 items-center gap-2 bg-bg/80 px-4 backdrop-blur-xl">
      {hasLocal ? (
        <Link href="/" className="-ml-2 flex size-11 items-center justify-center rounded-lg"><Icon name="arrow_back" label="Back to the app" className="size-6" /></Link>
      ) : sent ? (
        <button type="button" onClick={() => { setSent(false); setError(null) }} className="-ml-2 flex size-11 items-center justify-center rounded-lg">
          <Icon name="arrow_back" label="Back" className="size-6" />
        </button>
      ) : null}
      <img src="/icons/icon-192.png" alt="" width={32} height={32} className="rounded-lg" />
      <span className="font-mono text-sm font-bold uppercase tracking-wider text-primary">TalaRide</span>
      <span className="flex-1 truncate text-center font-display text-lg font-semibold">
        {sent ? 'Verify email' : tab === 'create' ? 'Create account' : 'Sign in'}
      </span>
      <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-text"><Icon name="person" className="size-5" /></span>
    </header>
  )

  if (sent) {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col px-4 pb-8">
        {header}
        <CodeStep email={email} busy={busy} error={error} phoneOnlyCount={phoneOnlyCount}
          onVerify={(c) => void verify(c)} onResend={sendCode} onChangeEmail={() => { setSent(false); setError(null) }} />
      </main>
    )
  }

  const creating = tab === 'create'
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-4 px-4 pb-8">
      {header}

      <div role="status" className={`flex items-start gap-3 rounded-xl px-4 py-3 ${online ? 'bg-ok/10' : 'bg-surface-low'}`}>
        <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${online ? 'animate-pulse bg-ok' : 'bg-muted'}`} />
        <div>
          <p className={`font-mono text-xs font-bold uppercase tracking-wider ${online ? 'text-ok' : 'text-muted'}`}>{online ? 'Online' : 'Offline'}</p>
          <p className="text-sm text-muted">
            {online ? 'An account backs up your records, syncs your phones, and sends maintenance reminders.'
              : 'You need a connection to sign in. You can still use the app without an account.'}
          </p>
        </div>
      </div>

      <button type="button" onClick={useWithoutAccount}
        className="flex min-h-12 items-center justify-between gap-2 rounded-xl bg-surface-low px-4 py-2 text-left">
        <span className="flex items-center gap-3 text-sm">
          <span className="flex size-8 items-center justify-center rounded-lg bg-surface"><Icon name="phone" className="size-5 text-muted" /></span>
          {hasLocal ? 'Not now?' : 'No signal, or rather stay local?'}
        </span>
        <span className="shrink-0 font-mono text-xs font-bold text-primary">{hasLocal ? 'Back to the app →' : 'Use without account →'}</span>
      </button>

      <div className="flex flex-col items-center gap-1 text-center">
        <div className="relative mb-2">
          <img src="/icons/icon-192.png" alt="" width={64} height={64} className="rounded-2xl shadow-md" />
        </div>
        <h1 className="text-3xl font-semibold">{creating ? 'Create your account' : hasLocal ? 'Back up your records' : 'Welcome back'}</h1>
        <p className="text-muted">
          {hasLocal ? 'Sign in or create an account. Everything on this phone moves into it.' : 'Your cars, service history, parts and maintenance reminders.'}
        </p>
      </div>

      <div role="tablist" aria-label="Sign in or create account" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-low p-1">
        {([['signin', 'Sign in', 'login'], ['create', 'Create account', 'person_add']] as const).map(([t, label, icon]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setError(null) }}
            className={`flex min-h-tap items-center justify-center gap-1.5 rounded-lg font-mono text-sm font-bold ${tab === t ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`}>
            <Icon name={icon} className="size-4" /> {label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-4 rounded-2xl bg-surface p-5 shadow-md">
        <form onSubmit={(e) => { e.preventDefault(); void sendCode() }} className="flex flex-col gap-4">
          {creating && (
            <InputRow id="name" icon="person" label="Your name (optional)" autoComplete="name" placeholder="e.g. Juan dela Cruz"
              value={name} onChange={(e) => setName(e.target.value)} />
          )}
          <InputRow id="email" icon="mail" label="Email" type="email" autoComplete="email" required placeholder="you@example.com"
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <p className="flex items-start gap-2 rounded-xl bg-surface-low p-3 text-sm text-muted">
            <Icon name="shield" className="mt-0.5 size-4 text-primary" />
            {creating ? 'We\'ll email you a 6-digit code to confirm it\'s you. No password needed.'
              : 'We\'ll email you a 6-digit code. Type it here; no link to open, so it works in the installed app.'}
          </p>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" disabled={busy}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-lg font-semibold text-primary-text shadow-md disabled:opacity-60">
            {busy ? 'Please wait…' : creating ? 'Create account and get code' : 'Send code'} <Icon name="arrow_forward" />
          </button>
        </form>

        {!creating && (
          <details className="group -mx-5 -mb-5 rounded-b-2xl bg-surface-low/60 px-5 py-2">
            <summary className="flex min-h-tap cursor-pointer list-none items-center justify-between font-mono text-sm font-semibold text-muted">
              <span className="flex items-center gap-2"><Icon name="lock" className="size-4" /> Or sign in with password</span>
              <Icon name="expand_more" className="size-5 transition group-open:rotate-180" />
            </summary>
            <form onSubmit={(e) => void withPassword(e)} className="flex flex-col gap-3 pb-3 pt-1">
              <InputRow id="password" icon="lock" label="Password" type="password" autoComplete="current-password" required
                value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" onClick={() => setForgot((f) => !f)} className="min-h-tap self-start text-sm font-semibold text-primary">
                Forgot password?
              </button>
              {forgot && (
                <p className="rounded-xl bg-surface p-3 text-sm text-muted">
                  Sign in with an email code above, then set a new password in Settings.
                </p>
              )}
              <button type="submit" disabled={busy || !email}
                className="flex min-h-tap items-center justify-center gap-2 rounded-xl bg-text px-4 font-semibold text-bg disabled:opacity-60">
                Sign in with password
              </button>
            </form>
          </details>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="font-mono text-xs font-semibold uppercase tracking-widest text-muted">Or continue with</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <button type="button" onClick={() => void oauth('google')}
        className="flex min-h-12 items-center justify-center gap-3 rounded-xl bg-surface px-4 font-semibold shadow-sm">
        <GoogleLogo /> Continue with Google
      </button>
      <button type="button" onClick={() => void oauth('apple')}
        className="flex min-h-12 items-center justify-center gap-3 rounded-xl bg-surface px-4 font-semibold shadow-sm">
        <AppleLogo /> Continue with Apple
      </button>
      {oauthError && <p role="alert" className="-mt-2 text-sm text-danger">{oauthError}</p>}

      <div className="flex items-start gap-3 rounded-2xl bg-surface-low p-4">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary"><Icon name="storage" className="size-4" /></span>
        <div>
          <p className="font-mono text-sm font-bold">Works without signal</p>
          <p className="text-sm text-muted">Your records are saved on this phone first, so you can log a service at the shop with no signal. They sync when you&apos;re back online.</p>
        </div>
      </div>

      <div className="flex flex-col items-center gap-1 text-center text-sm">
        <p className="text-muted">
          {creating ? 'Already have an account? ' : 'New to TalaRide? '}
          <button type="button" onClick={() => { setTab(creating ? 'signin' : 'create'); setError(null) }} className="min-h-tap font-semibold text-primary">
            {creating ? 'Sign in' : 'Create account'}
          </button>
        </p>
        {!hasLocal && (
          <button type="button" onClick={useWithoutAccount} className="flex min-h-tap items-center gap-1.5 rounded-xl px-4 font-semibold text-muted">
            <Icon name="phone" className="size-4" /> Skip for now: use without an account
          </button>
        )}
      </div>
    </main>
  )
}
