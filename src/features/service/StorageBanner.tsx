'use client'
import { useEffect, useState } from 'react'
import { Icon } from '@/components/ui/Icon'

/** Warns when local storage (receipt photos live here until uploaded) is more than 80% full. */
export function StorageBanner() {
  const [full, setFull] = useState(false)
  useEffect(() => {
    void (async () => {
      try {
        const { usage, quota } = await navigator.storage.estimate()
        if (usage && quota && usage / quota > 0.8) setFull(true)
      } catch {}
    })()
  }, [])
  if (!full) return null
  return (
    <p role="alert" className="flex items-start gap-2 rounded-2xl border border-accent-border bg-warn-bg p-3 text-sm text-warn">
      <Icon name="warning" className="mt-0.5 size-4" />
      Phone storage is almost full. Connect to the internet so photos can upload and free up space.
    </p>
  )
}
