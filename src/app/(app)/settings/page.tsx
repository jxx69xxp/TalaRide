'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useAccount, useUser } from '@/components/UserDbProvider'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Field } from '@/components/ui/Field'
import { EnablePush } from '@/components/EnablePush'
import { ReminderPrefs } from '@/components/ReminderPrefs'
import { setWorkOffline, useSyncStatus } from '@/lib/sync/engine'
import { getSupabase } from '@/lib/supabase/browser'

function PasswordForm() {
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const { error } = await getSupabase().auth.updateUser({ password: pw })
    setBusy(false)
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Password saved. You can now sign in with it.' })
    if (!error) setPw('')
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <Field label="New password" type="password" autoComplete="new-password" minLength={8} required value={pw}
        onChange={(e) => setPw(e.target.value)} error={msg && !msg.ok ? msg.text : null} />
      {msg?.ok && <p role="status" className="text-sm text-ok">{msg.text}</p>}
      <Button type="submit" variant="secondary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</Button>
    </form>
  )
}

export default function Settings() {
  const { email, local } = useUser()
  const { signOut, clearLocalData } = useAccount()
  const { workOffline } = useSyncStatus()
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl font-bold tracking-tight">Settings</h1>
      {local && (
        <Card className="flex flex-col gap-3 border-accent-border bg-accent-bg">
          <h2 className="font-display text-lg font-bold">Back up your records</h2>
          <p className="text-muted">
            You&apos;re using TalaRide without an account, so your records are only on this phone and reminders can&apos;t be sent.
            Sign in or create an account and everything here moves into it.
          </p>
          <Link href="/sign-in" className="flex min-h-tap items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-text shadow-sm">
            Sign in or create account
          </Link>
        </Card>
      )}
      <Card>
        <Link href="/vehicles" className="flex min-h-tap items-center text-primary">Vehicles</Link>
      </Card>
      {!local && (
        <>
          <Card className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold">Connection</h2>
            <label className="flex min-h-tap items-center gap-3">
              <input type="checkbox" className="size-5" checked={workOffline} onChange={(e) => setWorkOffline(e.target.checked)} />
              Work offline on this device
            </label>
            <p className="text-sm text-muted">Changes stay on this phone and sync when you turn this off.</p>
          </Card>
          <Card className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold">Notifications</h2>
            <EnablePush />
          </Card>
          <Card className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold">Reminders</h2>
            <ReminderPrefs />
          </Card>
          <Card className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold">Password</h2>
            <p className="text-sm text-muted">Optional. Lets you sign in without waiting for an email code.</p>
            <PasswordForm />
          </Card>
        </>
      )}
      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-bold">{local ? 'This phone' : 'Account'}</h2>
        {!local && <p className="text-muted">Signed in as <span className="text-text">{email}</span></p>}
        <Button variant={local ? 'danger' : 'secondary'} onClick={() => void clearLocalData()}>
          {local ? 'Delete all records on this phone' : 'Clear local data'}
        </Button>
        {!local && <Button variant="danger" onClick={() => void signOut()}>Sign out</Button>}
      </Card>
    </div>
  )
}
