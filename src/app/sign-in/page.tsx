'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getSupabase } from '@/lib/supabase/browser'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Field } from '@/components/ui/Field'

export default function SignIn() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void getSupabase().auth.getSession().then(({ data }) => data.session && router.replace('/'))
  }, [router])

  const sendCode = async () => {
    setBusy(true)
    setError(null)
    setNote(null)
    const { error } = await getSupabase().auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
    setBusy(false)
    if (error) return setError(error.message)
    if (sent) setNote('New code sent.')
    setSent(true)
  }

  const verify = async () => {
    setBusy(true)
    setError(null)
    const { error } = await getSupabase().auth.verifyOtp({ email, token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) return setError(error.message)
    router.replace('/')
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    void (sent ? verify() : sendCode())
  }

  const changeEmail = () => {
    setSent(false)
    setCode('')
    setError(null)
    setNote(null)
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-4">
      <header className="flex flex-col items-center gap-2 text-center">
        <img src="/icons/icon-192.png" alt="" width={64} height={64} className="rounded-2xl shadow-md" />
        <h1 className="text-4xl font-bold">Tala<span className="text-primary">Ride</span></h1>
        <p className="text-muted">Maintenance reminders, service history and shops for your car.</p>
      </header>

      <Card className="flex flex-col gap-4 p-6 shadow-md">
        {sent ? (
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl font-semibold">Enter 6-digit code</h2>
            <p className="text-muted">
              We sent a code to <span className="font-semibold text-text">{email}</span>.{' '}
              <button type="button" onClick={changeEmail} className="min-h-tap font-semibold text-primary underline-offset-4 hover:underline">
                Change email
              </button>
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl font-semibold">Sign in</h2>
            <p className="text-muted">We&apos;ll email you a 6-digit code. New here? The same code creates your account.</p>
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4">
          {sent ? (
            <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={error}
              className="[&_input]:text-center [&_input]:font-mono [&_input]:text-2xl [&_input]:tracking-[0.5em]" />
          ) : (
            <Field label="Email" type="email" autoComplete="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} error={error} />
          )}
          <Button type="submit" disabled={busy} className="min-h-12 text-lg font-semibold shadow-md">
            {busy ? 'Please wait…' : sent ? 'Verify and continue' : 'Send code'}
          </Button>
        </form>

        {sent && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted" role="status">{note ?? 'No email? Check spam, or resend.'}</span>
            <button type="button" onClick={() => void sendCode()} disabled={busy}
              className="min-h-tap shrink-0 whitespace-nowrap font-semibold text-primary disabled:opacity-50">
              Resend code
            </button>
          </div>
        )}
      </Card>

      <p className="text-center text-sm text-muted">
        Your records are saved on this phone and work without signal. They sync when you&apos;re online.
      </p>
    </main>
  )
}
