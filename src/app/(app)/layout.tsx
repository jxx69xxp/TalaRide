'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { openUserDb, type TalaDb } from '@/lib/local/repo'
import { adoptLocalData, getLocalUserId } from '@/lib/local/localMode'
import { getSupabase } from '@/lib/supabase/browser'
import { startSync } from '@/lib/sync/engine'
import { UserDbProvider, type AppUser } from '@/components/UserDbProvider'
import { SyncPill } from '@/components/SyncPill'
import { Splash } from '@/components/Splash'

const NAV = [['/', 'Home'], ['/history', 'History'], ['/parts', 'Parts'], ['/shops', 'Shops'], ['/settings', 'Settings']] as const

/** getSession() reads localStorage; an expired token can't refresh offline (getSession then returns no session), so fall back to the stored user. */
const storedUser = (): AppUser | null => {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!/^sb-.*-auth-token$/.test(k)) continue
      const u = JSON.parse(localStorage.getItem(k)!)?.user
      if (u?.id) return { id: u.id, email: u.email ?? '' }
    }
  } catch {}
  return null
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const path = usePathname()
  const [ready, setReady] = useState<{ db: TalaDb; user: AppUser; stop: () => void } | null>(null)
  const [step, setStep] = useState<'session' | 'records' | 'moving'>('session')

  useEffect(() => {
    const supabase = getSupabase()
    let stop = () => {}
    let cancelled = false
    // Offline, an expired token makes getSession retry its refresh for a long time; don't block the shell on it.
    const noSession = new Promise<{ data: { session: null } }>((r) => setTimeout(() => r({ data: { session: null } }), 2000))
    void Promise.race([supabase.auth.getSession(), noSession]).then(async ({ data }) => {
      if (cancelled) return
      const u = data.session?.user
      const user: AppUser | null = u ? { id: u.id, email: u.email ?? '' } : storedUser()
      const localId = getLocalUserId()
      if (!user && !localId) return router.replace('/sign-in')
      if (user && localId) {
        // Signed in after using the app without an account: move those records into the account.
        setStep('moving')
        await adoptLocalData(user.id)
        if (cancelled) return
      }
      setStep('records')
      const me: AppUser = user ?? { id: localId!, email: '', local: true }
      const db = openUserDb(me.id)
      if (!me.local) stop = startSync(db, supabase)
      // Ask the browser not to evict IndexedDB (device-only data lives there). Best effort.
      try { void navigator.storage?.persist?.().catch(() => {}) } catch {}
      setReady({ db, user: me, stop })
    })
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => ev === 'SIGNED_OUT' && router.replace('/sign-in'))
    return () => {
      cancelled = true
      stop()
      sub.subscription.unsubscribe()
    }
  }, [router])

  if (!ready) return <Splash step={step} />
  return (
    <UserDbProvider db={ready.db} user={ready.user} stop={ready.stop}>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-bg px-4 py-2">
        <span className="flex items-center gap-2">
          <img src="/icons/icon-192.png" alt="" width={28} height={28} className="rounded-lg" />
          <span className="font-mono text-sm font-bold uppercase tracking-wider text-primary">TalaRide</span>
        </span>
        <SyncPill />
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 p-4 pb-24">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex max-w-xl">
          {NAV.map(([href, label]) => {
            const active = href === '/' ? path === '/' : path.startsWith(href)
            return (
              <li key={href} className="flex-1">
                <Link href={href} aria-current={active ? 'page' : undefined}
                  className={`flex min-h-14 items-center justify-center text-sm ${active ? 'font-semibold text-primary' : 'text-muted'}`}>
                  {label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </UserDbProvider>
  )
}
