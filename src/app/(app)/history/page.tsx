'use client'
import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

/** History now lives in the Service tab's Chronological Log; keep old links (and their filters) working. */
function Redirect() {
  const router = useRouter()
  const sp = useSearchParams()
  useEffect(() => {
    const next = new URLSearchParams(sp.toString())
    next.set('view', 'log')
    const part = next.get('partTypeId') ?? next.get('type')
    if (part) { next.set('part', part); next.delete('partTypeId'); next.delete('type') }
    router.replace(`/service?${next}`)
  }, [router, sp])
  return <p className="text-muted">Opening service history…</p>
}

export default function Page() {
  return <Suspense fallback={<p className="text-muted">Opening service history…</p>}><Redirect /></Suspense>
}
