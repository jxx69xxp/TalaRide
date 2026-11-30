'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** Nearby search now lives on the Shops tab. */
export default function Nearby() {
  const router = useRouter()
  useEffect(() => { router.replace('/shops') }, [router])
  return <p className="text-muted">Opening Shops…</p>
}
