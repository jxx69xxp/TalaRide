'use client'
import { useEffect, useState } from 'react'
import { getSupabase } from '@/lib/supabase/browser'
import { Icon } from '@/components/ui/Icon'

/** Shop photo through the authenticated /api/places/photo proxy; a plain store icon when offline or unavailable. */
export function PlacePhoto({ name, className = '' }: { name?: string | null; className?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!name || !navigator.onLine) return
    let url: string | null = null
    let cancelled = false
    void (async () => {
      const token = (await getSupabase().auth.getSession()).data.session?.access_token
      if (!token) return
      const res = await fetch(`/api/places/photo?name=${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok || cancelled) return
      url = URL.createObjectURL(await res.blob())
      if (!cancelled) setSrc(url)
    })().catch(() => {})
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [name])
  return (
    <div className={`flex items-center justify-center overflow-hidden bg-surface-high text-muted ${className}`}>
      {src ? <img src={src} alt="" className="size-full object-cover" /> : <Icon name="store" className="size-10" />}
    </div>
  )
}
