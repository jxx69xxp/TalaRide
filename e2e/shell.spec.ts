import { test, expect } from '@playwright/test'

test('sign-in sends code then asks for the 6-digit code', async ({ page }) => {
  await page.route('**/auth/v1/otp*', (r) => r.fulfill({ status: 200, json: {} }))
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill('owner@example.com')
  await page.getByRole('button', { name: 'Send 6-Digit Verification Code' }).click()
  await expect(page.getByLabel('6-digit code')).toBeVisible()
})

test('unauthenticated / redirects to /sign-in', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/sign-in$/)
})

test('shell renders offline after one online load', async ({ page, context }) => {
  await page.goto('/sign-in')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload() // now controlled by the SW
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Send 6-Digit Verification Code' })).toBeVisible()
  await page.goto('/')
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(page.getByLabel('Email')).toBeVisible()
})

test('manifest is standalone TalaRide', async ({ request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json()
  expect(m.display).toBe('standalone')
  expect(m.name).toBe('TalaRide')
})

test('offline: precached /settings renders Settings (not Home); unvisited route gets offline page', async ({ page, context }) => {
  await page.goto('/sign-in')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  // Expired stored session: getSession can't refresh offline, so the guard falls back to the stored user.
  await page.evaluate(() => localStorage.setItem('sb-127-auth-token', JSON.stringify({
    access_token: 'x', refresh_token: 'y', token_type: 'bearer', expires_in: 3600, expires_at: 1,
    user: { id: '00000000-0000-4000-8000-000000000001', email: 'owner@example.com' },
  })))
  const res = await page.goto('/settings')
  expect(await res!.text()).not.toContain("hasn't been saved yet")
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await expect(page.getByText('owner@example.com')).toBeVisible()
  await page.goto('/never-cached') // any path absent from ROUTES in sw.js
  await expect(page.getByText("hasn't been saved yet")).toBeVisible()
})
