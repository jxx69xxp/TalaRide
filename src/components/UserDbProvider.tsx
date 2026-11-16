'use client'
import { createContext, useContext } from 'react'
import { Dexie } from 'dexie'
import { lossMessage, unsyncedCounts, type TalaDb } from '@/lib/local/repo'
import { getSupabase } from '@/lib/supabase/browser'
import { unsubscribePush } from '@/lib/push/support'
import { endLocalMode } from '@/lib/local/localMode'

/** `local`: no account; records stay on this phone and never sync. */
export type AppUser = { id: string; email: string; local?: boolean }
const Ctx = createContext<{ db: TalaDb; user: AppUser; stop: () => void } | null>(null)

export const UserDbProvider = ({ db, user, stop, children }: { db: TalaDb; user: AppUser; stop: () => void; children: React.ReactNode }) => (
  <Ctx.Provider value={{ db, user, stop }}>{children}</Ctx.Provider>
)

const useCtx = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useUserDb/useUser used outside UserDbProvider')
  return c
}
export const useUserDb = (): TalaDb => useCtx().db
export const useUser = (): AppUser => useCtx().user

const confirmLoss = async (db: TalaDb, what: string) => {
  const msg = lossMessage(await unsyncedCounts(db), what)
  return msg === null || window.confirm(msg)
}

/** Sign out / clear local data. Both ask first when device-only data (changes, conflicts, photos) exists; the local DB is deleted only after confirming. */
export const useAccount = () => {
  const { db, stop, user } = useCtx()
  // Stop sync before closing the DB so a running push/pull never hits a closed database.
  const dropDb = async () => {
    stop()
    db.close()
    await Dexie.delete(db.name)
  }
  return {
    signOut: async () => {
      if (!(await confirmLoss(db, 'Sign out'))) return
      // Best effort, while still signed in: stop this device getting the old account's reminders.
      // Capped so a missing service worker or no signal never blocks sign-out.
      await Promise.race([unsubscribePush(getSupabase()), new Promise((r) => setTimeout(r, 3000))]).catch(() => {})
      const { error } = await getSupabase().auth.signOut({ scope: 'local' })
      if (error) return window.alert(`Could not sign out: ${error.message}`)
      await dropDb()
      window.location.replace('/sign-in')
    },
    clearLocalData: async () => {
      if (user.local) {
        if (!window.confirm('Delete every record on this phone? You have no account, so this cannot be undone.')) return
        stop()
        db.close()
        await endLocalMode()
        return window.location.replace('/sign-in')
      }
      if (!(await confirmLoss(db, 'Clear local data'))) return
      await dropDb()
      window.location.reload() // session kept; the app reopens an empty DB and re-syncs
    },
  }
}
