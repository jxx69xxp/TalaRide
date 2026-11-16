import { SYNCED_TABLES, type SyncedTable, type TalaDb } from '@/lib/local/db'
import { toCamel } from './case'

/** Server rows (snake_case) with `updated_at >= cursor`, ordered by updated_at; all rows when cursor is null. */
export type FetchSince = (table: SyncedTable, cursor: string | null) => Promise<any[]>

export const pullAll = async (db: TalaDb, fetchSince: FetchSince, stopped: () => boolean = () => false): Promise<number> => {
  let applied = 0
  for (const table of SYNCED_TABLES) {
    if (stopped()) break
    const key = `cursor:${table}`
    const cursor = ((await db.meta.get(key))?.v as string | undefined) ?? null
    // ponytail: >= cursor + dedupe; commit-order skew ignored for single user
    const rows = await fetchSince(table, cursor)
    if (stopped()) break
    if (!rows.length) continue
    await db.transaction('rw', [db.table(table), db.outbox, db.conflicts, db.meta], async () => {
      let max = cursor
      for (const raw of rows) {
        if (max === null || raw.updated_at > max) max = raw.updated_at
        const row = toCamel(raw)
        if (await db.outbox.where('[table+id]').equals([table, row.id]).count()) continue
        const c: any = await db.conflicts.get([table, row.id])
        if (c) {
          if (!c.theirs || c.theirs.version < row.version) await db.conflicts.update([table, row.id], { theirs: row })
          continue
        }
        const local = await db.table(table).get(row.id)
        if (local && local.version >= row.version) continue
        await db.table(table).put(row)
        applied++
      }
      await db.meta.put({ k: key, v: max })
    })
  }
  return applied
}
