import { expect, test } from '@playwright/test'
import { mockOwner, keepEventStreamOpen } from './fixtures/api'

test('initial Enter cannot create a location while the current quota is being verified', async ({
  page,
}) => {
  await mockOwner(page)
  await keepEventStreamOpen(page)
  await page.goto('/onboarding/location')
  const add = page.getByTestId('add-location')
  await expect(add).toBeEnabled()
  await add.focus()
  await expect(add).toBeFocused()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let writes = 0
  page.on('request', (request) => {
    if (request.method() === 'POST') writes += 1
  })
  await page.route('**/api/v1/organization/tariff', async (route) => {
    expect(route.request().method()).toBe('GET')
    await gate
    await route.fallback()
  })
  const refetch = page.waitForRequest('**/api/v1/organization/tariff')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refetch
  await expect(add).toBeDisabled()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Добавить точку', exact: true })).toHaveCount(0)
  expect(writes).toBe(0)
  release()
  await expect(add).toBeEnabled()
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Добавить точку', exact: true })).toBeVisible()
  expect(writes).toBe(0)
})
