'use client'
import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

/** Parts now lives in the Service tab's Last Replaced Summary; keep old links (and their filters) working. */
function Redirect() {
  const router = useRouter()
  const sp = useSearchParams()
  useEffect(() => {
    const next = new URLSearchParams(sp.toString())
    const part = next.get('type')
    if (part) { next.set('part', part); next.delete('type') }
    router.replace(`/service${next.size ? `?${next}` : ''}`)
  }, [router, sp])
  return <p className="text-muted">Opening parts summary…</p>
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Opening parts summary…</p>}><Redirect /></Suspense>
}
