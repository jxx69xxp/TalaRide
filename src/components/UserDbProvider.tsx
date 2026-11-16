'use client'
import { createContext, useContext } from 'react'
import { Dexie } from 'dexie'
import type { TalaDb } from '@/lib/local/repo'
import { getSupabase } from '@/lib/supabase/browser'

export type AppUser = { id: string; email: string }
const Ctx = createContext<{ db: TalaDb; user: AppUser } | null>(null)

export const UserDbProvider = ({ db, user, children }: { db: TalaDb; user: AppUser; children: React.ReactNode }) => (
  <Ctx.Provider value={{ db, user }}>{children}</Ctx.Provider>
)

const useCtx = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useUserDb/useUser used outside UserDbProvider')
  return c
}
export const useUserDb = (): TalaDb => useCtx().db
export const useUser = (): AppUser => useCtx().user

const confirmLoss = async (db: TalaDb, what: string) => {
  const n = await db.outbox.count()
  return n === 0 || window.confirm(`You have ${n} unsynced changes. ${what} and lose them?`)
}

/** Sign out / clear local data. Both ask first when unsynced changes exist; the local DB is deleted only after confirming. */
export const useAccount = () => {
  const db = useUserDb()
  return {
    signOut: async () => {
      if (!(await confirmLoss(db, 'Sign out'))) return
      await getSupabase().auth.signOut({ scope: 'local' })
      db.close()
      await Dexie.delete(db.name)
      window.location.replace('/sign-in')
    },
    clearLocalData: async () => {
      if (!(await confirmLoss(db, 'Clear local data'))) return
      db.close()
      await Dexie.delete(db.name)
      window.location.reload() // session kept; the app reopens an empty DB and re-syncs
    },
  }
}
