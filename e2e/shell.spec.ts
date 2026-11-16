import { test, expect } from '@playwright/test'

test('sign-in sends code then asks for the 6-digit code', async ({ page }) => {
  await page.route('**/auth/v1/otp*', (r) => r.fulfill({ status: 200, json: {} }))
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill('owner@example.com')
  await page.getByRole('button', { name: 'Send code' }).click()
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
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible()
  await page.goto('/')
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(page.getByLabel('Email')).toBeVisible()
})

test('manifest is standalone TalaRide', async ({ request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json()
  expect(m.display).toBe('standalone')
  expect(m.name).toBe('TalaRide')
})
