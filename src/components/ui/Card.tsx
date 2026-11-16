import type { HTMLAttributes } from 'react'

/** White card with a thin slate border, as in the garage design. */
export function Card({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`rounded-2xl border border-border bg-surface p-4 shadow-sm ${className}`} />
}
