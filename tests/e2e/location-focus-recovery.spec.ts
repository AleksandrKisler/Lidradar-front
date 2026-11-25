import { expect, test } from '@playwright/test'
import { mockOwner, keepEventStreamOpen } from './fixtures/api'

for (const moveFocus of [false, true]) {
  test(`quota refetch during Escape: ${moveFocus ? 'respect subsequent user focus' : 'restore actual Add invoker after readiness'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await mockOwner(page)
    await keepEventStreamOpen(page)
    const initialCurrent = page.waitForResponse('**/api/v1/organization/tariff')
    await page.goto('/onboarding/location')
    await (await initialCurrent).finished()
    const add = page.getByTestId('add-location')
    await expect(add).toBeEnabled()
    await add.focus()
    await expect(add).toBeFocused()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Добавить точку', exact: true })
    await expect(dialog.getByLabel('Название точки')).toBeFocused()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let heldCurrentGets = 0
    await page.route('**/api/v1/organization/tariff', async (route) => {
      expect(route.request().method()).toBe('GET')
      heldCurrentGets += 1
      await gate
      await route.fallback()
    })
    const refetch = page.waitForRequest('**/api/v1/organization/tariff')
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await refetch
    expect(heldCurrentGets).toBe(1)
    await expect(add).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(add).toBeDisabled()
    await expect(add).not.toBeFocused()
    const account = page.getByRole('link', { name: 'Аккаунт', exact: true })
    if (moveFocus) {
      await account.focus()
      await expect(account).toBeFocused()
    }
    const currentResponse = page.waitForResponse('**/api/v1/organization/tariff')
    release()
    const response = await currentResponse
    expect(response.status()).toBe(200)
    expect(await response.json()).toMatchObject({ required: false, locationUsed: 1 })
    expect(heldCurrentGets).toBe(1)
    await expect(add).toBeEnabled()
    await expect(moveFocus ? account : add).toBeFocused()
  })
}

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
