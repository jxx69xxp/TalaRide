import type { OutboxEntry, SyncedTable, TalaDb } from '@/lib/local/db'
import { toCamel } from './case'

export type ApplyFn = (
  table: SyncedTable,
  row: object,
  baseVersion: number,
  opId: string,
) => Promise<{ status: 'applied'; row: any } | { status: 'conflict'; server_row: any }>

/** The server answered with a Postgres error: retrying the same op will never succeed. */
export class ChangeRejected extends Error {
  constructor(message: string, public code: string) {
    super(message)
    this.name = 'ChangeRejected'
  }
}

// Retryable SQLSTATE classes: connection (08), rollback/serialization (40), resources (53, 54),
// object state / lock (55), operator intervention / statement timeout (57), system (58).
const TRANSIENT = /^(08|40|53|54|55|57|58)/

/**
 * True when a Postgres error code means the server refused this change for good.
 * Fetch failures come back with code '' and PostgREST/auth problems with PGRSTxxx: retryable.
 * 42501 (not authorized) usually means a dead session, so it must not park the queue either.
 */
export const isRejection = (code: string | undefined): code is string =>
  !!code && /^[0-9A-Z]{5}$/.test(code) && !TRANSIENT.test(code) && code !== '42501'

/** Park every queued change for this id in `conflicts`, flag the local row, and drop its outbox entries. */
const park = (db: TalaDb, e: OutboxEntry, theirs: object | null, error?: string) =>
  db.transaction('rw', [db.table(e.table), db.outbox, db.conflicts], async () => {
    if (!(await db.outbox.get(e.seq!))) return false // another run already handled it
    const q = db.outbox.where('[table+id]').equals([e.table, e.id])
    const entries = await q.sortBy('seq')
    // saveRow payloads are full merged rows, so the newest one carries every local edit.
    const mine = entries.at(-1)?.payload ?? e.payload
    await db.conflicts.put({ table: e.table, id: e.id, mine, theirs, ...(error ? { error } : {}) })
    await db.table(e.table).update(e.id, { _needsAttention: true })
    await q.delete()
    return true
  })

const SERVER_FIELDS = new Set(['id', 'ownerId', 'version', 'createdAt', 'updatedAt', 'lastOpId'])
/** Equal on every non-server field (undefined and null count as the same). */
const sameContent = (mine: Record<string, any>, theirs: Record<string, any>) =>
  [...new Set([...Object.keys(mine), ...Object.keys(theirs)])]
    .filter((k) => !SERVER_FIELDS.has(k) && !k.startsWith('_'))
    .every((k) => JSON.stringify(mine[k] ?? null) === JSON.stringify(theirs[k] ?? null))

/** `stopped` is checked before each entry so a torn-down engine stops touching the db. */
export const pushOutbox = async (db: TalaDb, apply: ApplyFn, stopped: () => boolean = () => false) => {
  let pushed = 0, conflicts = 0, failed = 0
  while (!stopped()) {
    const e = await db.outbox.orderBy('seq').first()
    if (!e) break
    const { _needsAttention, ...row } = e.payload as Record<string, unknown>
    let res: Awaited<ReturnType<ApplyFn>>
    try {
      res = await apply(e.table, row, e.baseVersion, e.opId)
    } catch (err) {
      if (err instanceof ChangeRejected) {
        if (await park(db, e, null, err.message)) conflicts++
        continue
      }
      await db.outbox.update(e.seq!, { attempts: e.attempts + 1, lastError: (err as Error)?.message ?? String(err) })
      failed++
      break
    }
    if (res.status === 'conflict' && !sameContent(row, toCamel(res.server_row))) {
      if (await park(db, e, toCamel(res.server_row))) conflicts++
      continue
    }
    // An identical-content conflict (e.g. two devices seeded the same default) counts as applied.
    const server = toCamel(res.status === 'conflict' ? res.server_row : res.row)
    const done = await db.transaction('rw', [db.table(e.table), db.outbox], async () => {
      if (!(await db.outbox.get(e.seq!))) return false // another run already handled it
      await db.outbox.delete(e.seq!)
      const rest = db.outbox.where('[table+id]').equals([e.table, e.id])
      if (await rest.count()) {
        await rest.modify({ baseVersion: server.version })
        await db.table(e.table).update(e.id, { version: server.version, lastOpId: server.lastOpId, updatedAt: server.updatedAt })
      } else {
        await db.table(e.table).put(server)
      }
      return true
    })
    if (done) pushed++
  }
  return { pushed, conflicts, failed }
}
