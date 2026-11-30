'use client'
import { useLiveQuery } from 'dexie-react-hooks'
import { useUser, useUserDb } from '@/components/UserDbProvider'
import { resolveConflict } from '@/lib/sync/conflicts'
import type { SyncedTable } from '@/lib/local/repo'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'

const show = (row: unknown) =>
  Object.entries((row ?? {}) as Record<string, unknown>).filter(([k]) => !k.startsWith('_'))

function Version({ title, row, other }: { title: string; row: unknown; other: unknown }) {
  const o = (other ?? {}) as Record<string, unknown>
  return (
    <div className="min-w-0 flex-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <dl className="text-sm">
        {show(row).map(([k, v]) => (
          <div key={k} className={JSON.stringify(v) !== JSON.stringify(o[k]) ? 'font-semibold text-primary' : 'text-muted'}>
            <dt className="inline">{k}: </dt><dd className="inline break-words">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default function Conflicts() {
  const db = useUserDb()
  const { id: ownerId } = useUser()
  const list = useLiveQuery(() => db.conflicts.toArray(), [db])
  if (list && list.length === 0) return <EmptyState title="No conflicts">Everything is in sync.</EmptyState>
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl font-bold tracking-tight">Conflicts</h1>
      {list?.map((c: any) => {
        const resolve = (pick: 'mine' | 'theirs') => void resolveConflict(db, c.table as SyncedTable, c.id, pick, ownerId)
        return (
          <Card key={`${c.table}/${c.id}`} className="flex flex-col gap-3">
            <p className="font-medium">{c.table}</p>
            {c.theirs ? (
              <div className="flex gap-3">
                <Version title="Mine" row={c.mine} other={c.theirs} />
                <Version title="Theirs" row={c.theirs} other={c.mine} />
              </div>
            ) : (
              <>
                <p role="alert" className="text-danger">{c.error ?? 'The server rejected this change.'}</p>
                <Version title="Mine" row={c.mine} other={null} />
              </>
            )}
            <div className="flex gap-2">
              {c.theirs ? (
                <>
                  <Button className="flex-1" onClick={() => resolve('mine')}>Keep mine</Button>
                  <Button variant="secondary" className="flex-1" onClick={() => resolve('theirs')}>Keep theirs</Button>
                </>
              ) : (
                <Button variant="danger" className="flex-1" onClick={() => resolve('theirs')}>Discard my change</Button>
              )}
            </div>
          </Card>
        )
      })}
    </div>
  )
}
