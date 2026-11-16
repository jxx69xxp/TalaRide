import type { SyncedTable, TalaDb } from '@/lib/local/db'

/** Settle a parked conflict. 'mine' re-queues the local row on top of the server version; 'theirs' adopts the server row. */
export const resolveConflict = (db: TalaDb, table: SyncedTable, id: string, pick: 'mine' | 'theirs', ownerId: string) =>
  db.transaction('rw', [db.table(table), db.outbox, db.conflicts, db.meta], async () => {
    const c: any = await db.conflicts.get([table, id])
    if (!c) return
    // Edits made after the conflict were queued against a stale base; the local row already holds them.
    await db.outbox.where('[table+id]').equals([table, id]).delete()
    if (pick === 'mine') {
      const { _needsAttention, ...mine } = (await db.table(table).get(id)) ?? c.mine
      const row = { ...mine, id, ownerId, version: c.theirs?.version ?? mine.version }
      await db.table(table).put(row)
      await db.outbox.add({ table, id, opId: crypto.randomUUID(), payload: row, baseVersion: row.version, attempts: 0 })
    } else if (c.theirs) {
      const { _needsAttention, ...theirs } = c.theirs
      await db.table(table).put(theirs)
    } else {
      // Rejected change: the server may still hold this row, and the cursor has moved past it. Refetch the table.
      await db.table(table).delete(id)
      await db.meta.delete(`cursor:${table}`)
    }
    await db.conflicts.delete([table, id])
  })
