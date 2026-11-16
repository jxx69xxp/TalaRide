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
import { Icon } from '@/components/ui/Icon'

const NAV = [
  ['/', 'Garage', 'car'], ['/service', 'Service', 'build'], ['/schedule', 'Schedule', 'event'],
  ['/shops', 'Shops', 'location'], ['/settings', 'Settings', 'tune'],
] as const

/** Header subtitle per section; the first matching prefix wins. */
const SECTIONS: [string, string][] = [
  ['/service/new', 'Log Service Entry'], ['/service', 'Service And Parts'], ['/parts', 'Service And Parts'],
  ['/schedule', 'Maintenance Schedule'], ['/shops', 'Shops'], ['/vehicles', 'My Garage'], ['/mileage', 'Log Mileage'],
  ['/checklist', 'Pre-Trip Check'], ['/settings', 'Settings & Sync'], ['/conflicts', 'Review Changes'], ['/', 'Garage'],
]
const sectionFor = (path: string) => SECTIONS.find(([p]) => (p === '/' ? path === '/' : path.startsWith(p)))?.[1] ?? 'Garage'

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
      <header className="sticky top-0 z-40 border-b border-border bg-surface/90 pt-[env(safe-area-inset-top)] shadow-sm backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-2 px-4">
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <img src="/icons/icon-192.png" alt="" width={32} height={32} className="shrink-0 rounded-lg" />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate font-display text-lg font-bold tracking-tight">TalaRide</span>
              <span className="truncate text-xs text-muted">{sectionFor(path)}</span>
            </span>
          </Link>
          <span className="flex shrink-0 items-center gap-2">
            <SyncPill />
            <Link href="/settings" aria-label="Settings and account"
              className="flex size-9 items-center justify-center rounded-full bg-surface-high text-muted ring-2 ring-border">
              <Icon name="person" className="size-5" />
            </Link>
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-28 pt-4">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.05)] backdrop-blur-xl">
        <ul className="mx-auto flex h-16 max-w-xl items-center justify-around px-1">
          {NAV.map(([href, label, icon]) => {
            const active = href === '/' ? path === '/' || path.startsWith('/vehicles') || path.startsWith('/mileage') || path.startsWith('/checklist')
              : href === '/service' ? path.startsWith('/service') || path.startsWith('/parts') || path.startsWith('/history')
              : href === '/shops' ? path.startsWith('/shops') || path.startsWith('/nearby')
              : path.startsWith(href)
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? 'page' : undefined}
                  className={`flex min-h-12 min-w-14 flex-col items-center justify-center rounded-lg px-1 ${active ? 'font-bold text-primary' : 'text-muted'}`}>
                  <Icon name={icon} className="size-6" />
                  <span className="mt-0.5 text-[11px] leading-none">{label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </UserDbProvider>
  )
}
