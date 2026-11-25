import { expect, test, type Page } from '@playwright/test'
import { keepEventStreamOpen, mockOwner, TENANT_ID } from './fixtures/api'
import { readySettingsHeader } from './fixtures/settings-desktop-header'

const maximumName = 'Я'.repeat(200) // OpenAPI RegisterRequest.displayName: maxLength200.
async function profile(page: Page, displayName: string, role: 'OWNER' | 'MANAGER') {
  await page.clock.setFixedTime(new Date('2026-10-25T11:30:00Z'))
  await mockOwner(page, { events: 'silent', role })
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '01990000-0000-7000-8000-000000000101',
          email: 'owner@example.test',
          displayName,
          status: 'ACTIVE',
          emailVerifiedAt: '2026-09-01T09:00:00Z',
          deletionDueAt: null,
          createdAt: '2026-09-01T09:00:00Z',
          updatedAt: '2026-09-01T09:00:00Z',
        },
        memberships: [{ tenantId: TENANT_ID, organizationName: 'Студия «Блик»', role }],
        canCreateOrganization: false,
      },
    }),
  )
}
const scenarios = [
  { role: 'OWNER', path: '/radar', heading: 'Radar' },
  { role: 'MANAGER', path: '/radar', heading: 'Radar' },
  { role: 'OWNER', path: '/conversations', heading: 'Диалоги' },
  { role: 'MANAGER', path: '/conversations', heading: 'Диалоги' },
  { role: 'OWNER', path: '/integrations', heading: 'Интеграции' },
] as const

for (const { role, path, heading } of scenarios) {
  test(`V2 profile max200 ${role} ${path}: full name, actions and no page overflow`, async ({
    page,
  }) => {
    test.setTimeout(60_000)
    await profile(page, maximumName, role)
    const writes: string[] = []
    page.on('request', (request) => {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url())
    })
    for (const width of [320, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 })
      await page.goto(path)
      await expect(
        page.getByRole('heading', { name: heading, exact: true, level: 1 }),
      ).toBeVisible()
      await readySettingsHeader(page)
      const footer = page.locator('footer.package-profile')
      if (width < 768) {
        await expect(footer).toBeVisible()
        await footer.scrollIntoViewIfNeeded()
        const name = footer.getByText(maximumName, { exact: true })
        await expect(name).toHaveText(maximumName)
        const bounds = await name.evaluate((element) => ({
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          height: element.getBoundingClientRect().height,
          lineHeight: parseFloat(getComputedStyle(element).lineHeight),
        }))
        expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.clientWidth)
        expect(bounds.height).toBeGreaterThan(bounds.lineHeight)
        if (width === 390)
          await page.screenshot({ path: test.info().outputPath('profile-390.png'), fullPage: true })
        const account = footer.getByRole('link', { name: /^Аккаунт/ })
        await expect(account).toHaveAttribute('href', '/account')
        for (const control of [
          account,
          footer.getByRole('link', { name: 'Настройки', exact: true }),
          footer.getByRole('button', { name: 'Выйти', exact: true }),
        ]) {
          await control.focus()
          await expect(control).toBeFocused()
          await expect(control).toBeInViewport()
        }
      } else {
        await expect(footer).not.toBeVisible()
        await expect(
          page.locator('main p[title]').filter({ hasText: maximumName }),
        ).toHaveAttribute('title', maximumName)
      }
      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
        viewport: innerWidth,
      }))
      expect(overflow.page).toBeLessThanOrEqual(overflow.viewport)
      expect(overflow.body).toBeLessThanOrEqual(overflow.viewport)
    }
    expect(writes).toEqual([])
  })
}

test('D3r9 mobile shell uses the exact overview and profile geometry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await profile(page, 'Мария Владелец', 'OWNER')
  await keepEventStreamOpen(page)
  await page.goto('/integrations')
  await expect(page.getByRole('heading', { name: 'Интеграции', exact: true })).toBeVisible()
  await expect(page.locator('.integration-refresh')).toBeEnabled()
  await readySettingsHeader(page)
  await expect(
    page.getByText('Обновления недоступны: обновляйте вручную', { exact: true }),
  ).toHaveCount(0)
  const appbar = (await page.locator('header.package-appbar').boundingBox())!
  expect(appbar).toMatchObject({ x: 16, y: 16, width: 358, height: 64 })
  const content = (await page.locator('.integrations-page').boundingBox())!
  expect(content).toMatchObject({ x: 16, y: 96, width: 358 }) // 3113:21517.
  await expect(page.locator('.package-context--integrations')).not.toBeVisible()
  const footer = page.locator('footer.package-profile')
  await footer.scrollIntoViewIfNeeded()
  const name = footer.getByText('Мария Владелец', { exact: true })
  await expect(name).toHaveCSS('font-size', '15px')
  await expect(name).toHaveCSS('line-height', '22px')
  const context = footer.locator(':scope > div').first()
  await expect(context).toContainText('Студия «Блик»')
  await expect(context).toContainText('Все точки')
  await expect(context).toContainText('25 октября 2026')
  await expect(context).toContainText('14:30 МСК')
  await expect(context).toHaveCSS('font-size', '13px')
  await expect(context).toHaveCSS('line-height', '19px')
  expect((await footer.boundingBox())!.width).toBe(358)
  expect((await footer.boundingBox())!.height).toBe(151) // 3113:21613 metadata.
  const account = (await footer.getByRole('link', { name: /^Аккаунт/ }).boundingBox())!
  const settings = (await footer
    .getByRole('link', { name: 'Настройки', exact: true })
    .boundingBox())!
  const logout = (await footer.getByRole('button', { name: 'Выйти', exact: true }).boundingBox())!
  expect(account).toMatchObject({ width: 93, height: 44 })
  expect(settings).toMatchObject({ width: 44, height: 44 })
  expect(logout).toMatchObject({ width: 64, height: 44 })
  expect(settings.x - account.x - account.width).toBe(8)
  expect(logout.x - settings.x - settings.width).toBe(8)
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollHeight -
        (document.querySelector('footer.package-profile')!.getBoundingClientRect().bottom +
          scrollY),
    ),
  ).toBe(46)
})
