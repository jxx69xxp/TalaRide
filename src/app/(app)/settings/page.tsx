'use client'
import Link from 'next/link'
import { useAccount, useUser } from '@/components/UserDbProvider'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EnablePush } from '@/components/EnablePush'
import { ReminderPrefs } from '@/components/ReminderPrefs'
import { setWorkOffline, useSyncStatus } from '@/lib/sync/engine'

export default function Settings() {
  const { email } = useUser()
  const { signOut, clearLocalData } = useAccount()
  const { workOffline } = useSyncStatus()
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Settings</h1>
      <Card>
        <Link href="/vehicles" className="flex min-h-tap items-center text-primary">Vehicles</Link>
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">Connection</h2>
        <label className="flex min-h-tap items-center gap-3">
          <input type="checkbox" className="size-5" checked={workOffline} onChange={(e) => setWorkOffline(e.target.checked)} />
          Work offline on this device
        </label>
        <p className="text-sm text-muted">Changes stay on this phone and sync when you turn this off.</p>
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">Notifications</h2>
        <EnablePush />
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">Reminders</h2>
        <ReminderPrefs />
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">Account</h2>
        <p className="text-muted">Signed in as <span className="text-text">{email}</span></p>
        <Button variant="secondary" onClick={() => void clearLocalData()}>Clear local data</Button>
        <Button variant="danger" onClick={() => void signOut()}>Sign out</Button>
      </Card>
    </div>
  )
}
