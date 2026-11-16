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
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void getSupabase().auth.getSession().then(({ data }) => data.session && router.replace('/'))
  }, [router])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const auth = getSupabase().auth
    const { error } = sent
      ? await auth.verifyOtp({ email, token: code.trim(), type: 'email' })
      : await auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
    setBusy(false)
    if (error) return setError(error.message)
    if (sent) router.replace('/')
    else setSent(true)
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-4">
      <h1 className="text-2xl font-semibold text-primary">TalaRide</h1>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Email" type="email" autoComplete="email" required value={email} disabled={sent}
            onChange={(e) => setEmail(e.target.value)} />
          {sent && (
            <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              required value={code} onChange={(e) => setCode(e.target.value)} error={error} />
          )}
          {!sent && error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={busy}>{sent ? 'Verify' : 'Send code'}</Button>
        </form>
      </Card>
    </main>
  )
}
