import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { test, expect } from '@playwright/test'

// Local Supabase only: keys + Mailpit URL come from env vars or `npx supabase status -o env`.
const status = (() => {
  const out = execSync('npx supabase status -o env', { encoding: 'utf8' })
  return Object.fromEntries([...out.matchAll(/^([A-Z_]+)="?(.*?)"?$/gm)].map((m) => [m[1], m[2]]))
})()
const API = process.env.SUPABASE_URL ?? status.API_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? status.SERVICE_ROLE_KEY
const MAILPIT = process.env.MAILPIT_URL ?? status.MAILPIT_URL
const admin = createClient(API, KEY, { auth: { persistSession: false, autoRefreshToken: false } })

const email = `e2e+${Date.now()}@example.test`
let userId = ''

test.beforeAll(async () => {
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (error) throw error
  userId = data.user.id
})
test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId)
})

// Local Mailpit mail carries a magic link, not the code (the default template has no {{ .Token }}),
// so read the 6-digit code from the admin API. Production uses a {{ .Token }} template (see README).
// Mailpit still receives the "Send code" mail; we only assert it arrived.
async function otpFor(): Promise<string> {
  await expect.poll(async () => {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json()
    return list.messages?.length ?? 0
  }, { timeout: 20_000 }).toBeGreaterThan(0)
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw error
  return data.properties.email_otp
}

test.setTimeout(90_000)
test('offline service log survives reload, syncs online, and updates the schedule', async ({ page, context }) => {
  // Sign in through the real UI.
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send code' }).click()
  await page.getByLabel('6-digit code').fill(await otpFor())
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page).toHaveURL(/\/$/)

  // Add a gas vehicle; engine oil: every 6 months, last done 2026-05-01 at 10000 km.
  await page.goto('/vehicles/new')
  await page.getByLabel('Nickname').fill('E2E Car')
  await page.getByLabel('Brand').fill('Toyota')
  await page.getByLabel('Model').fill('Vios')
  await page.getByLabel('Year').fill('2020')
  await page.getByLabel('Current odometer (km)').fill('10000')
  await page.getByRole('button', { name: 'Next: review schedule' }).click()
  await page.getByRole('checkbox', { name: 'I know when this was last done' }).first().check()
  await page.getByLabel('Last done on').first().fill('2026-05-01')
  await page.getByLabel('Odometer (km)').first().fill('10000')
  await expect(page.getByLabel('Every (months)').first()).toHaveValue('6')
  await page.getByRole('button', { name: 'Save vehicle' }).click()
  await expect(page).toHaveURL(/\/vehicles$/)

  // Service worker must be active and the routes cached before going offline.
  await page.evaluate(() => navigator.serviceWorker.ready)
  for (const path of ['/service/new', '/history', '/schedule']) {
    await page.goto(path)
    await expect(page.locator('h1')).toBeVisible()
  }
  await page.reload() // now controlled by the SW
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()

  // Go offline and log the service.
  await page.goto('/service/new')
  await expect(page.getByLabel('Vehicle')).toHaveValue(/.+/)
  await context.setOffline(true)
  await expect(page.getByRole('button', { name: 'Offline' })).toBeVisible()
  await page.getByLabel('Date').fill('2026-11-15')
  await page.getByLabel('Odometer (km)').fill('15000')
  await page.getByLabel('Part or service').selectOption({ label: 'Engine oil & filter' })
  await page.getByRole('button', { name: 'Save service' }).click()
  await expect(page).toHaveURL(/\/history$/)

  // Survives an offline reload, with a pending change.
  await page.reload()
  await expect(page.getByText('2026-11-15')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Offline$/ })).toBeVisible()
  // The pill reads "Offline" while offline, so check the pending count in the Dexie outbox (brief: pending >= 1).
  const pending = () => page.evaluate((name) => new Promise<number>((res, rej) => {
    const open = indexedDB.open(name)
    open.onerror = () => rej(open.error)
    open.onsuccess = () => {
      const req = open.result.transaction('outbox').objectStore('outbox').count()
      req.onsuccess = () => { open.result.close(); res(req.result) }
      req.onerror = () => rej(req.error)
    }
  }), `talaride_${userId}`)
  expect(await pending()).toBeGreaterThanOrEqual(1)

  // Back online: wait for the automatic sync first, tap the pill only as a fallback.
  await context.setOffline(false)
  const serverEvents = async () => {
    const { data } = await admin.from('service_events').select('date').eq('owner_id', userId).eq('date', '2026-11-15')
    return data?.length ?? 0
  }
  try {
    await expect.poll(serverEvents, { timeout: 10_000 }).toBe(1)
  } catch {
    console.log('FALLBACK: sync did not start on reconnect within 10s; tapping the pill')
    await expect.poll(async () => {
      await page.getByRole('button', { name: /^Offline$|^\d+ pending|^Sync error|^Synced|^Not synced$/ }).click({ timeout: 1000 }).catch(() => {})
      return serverEvents()
    }, { timeout: 20_000 }).toBe(1)
  }
  await expect(page.getByRole('button', { name: /^Synced \d/ })).toBeVisible({ timeout: 15_000 })
  expect(await pending()).toBe(0)

  const { data: rules } = await admin.from('service_rules').select('name').eq('owner_id', userId).ilike('name', '%oil%')
  expect(rules?.length).toBeGreaterThan(0)

  // Schedule renders dates as ISO yyyy-mm-dd: 2026-11-15 + 6 months.
  await page.goto('/schedule')
  const oil = page.locator('div', { hasText: /Change engine oil/ }).filter({ hasText: 'Next due:' }).last()
  await expect(oil).toContainText('Next due: 2027-05-15')
})
