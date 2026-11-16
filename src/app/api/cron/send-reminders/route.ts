import { createHash, timingSafeEqual } from 'node:crypto'
import { sendNotification, setVapidDetails } from 'web-push'
import { adminClient } from '@/lib/supabase/admin'
import { runReminders, type EmailFn, type PushFn } from '@/lib/reminders/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const hash = (s: string) => createHash('sha256').update(s).digest()

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  const given = req.headers.get('authorization') ?? ''
  if (!secret || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) return json({ error: 'Unauthorized' }, 401)
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'Not configured' }, 503)

  const { VAPID_SUBJECT, NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, RESEND_API_KEY, REMINDER_FROM_EMAIL } = process.env
  let push: PushFn | null = null
  if (VAPID_SUBJECT && NEXT_PUBLIC_VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    setVapidDetails(VAPID_SUBJECT, NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
    push = (sub, payload) =>
      sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload))
  }
  const email: EmailFn | null = RESEND_API_KEY && REMINDER_FROM_EMAIL
    ? async (to, subject, text) => {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: REMINDER_FROM_EMAIL, to, subject, text }),
      })
      if (!res.ok) throw Object.assign(new Error('resend'), { statusCode: res.status })
    }
    : null

  const counts = await runReminders(adminClient(), { push, email, now: new Date(), appUrl: process.env.NEXT_PUBLIC_APP_URL || undefined })
  return json(counts)
}
