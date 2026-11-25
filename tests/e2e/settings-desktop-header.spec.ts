import { expect, test } from '@playwright/test'
import { mockOwner } from './fixtures/api'
import {
  HEADER_ROUTES,
  openHeaderOverlay,
  readySettingsHeader,
  settingsHeaderFixture,
  settingsV2HeaderGeometry,
} from './fixtures/settings-desktop-header'

test.use({ locale: 'ru-RU', timezoneId: 'Europe/Moscow', reducedMotion: 'reduce' })

const shellAccount =
  '.package-appbar a[href="/account"], [data-testid="settings-shell-context"] a[href="/account"], .package-profile a[href="/account"]'
const layouts = [
  { name: 'desktop', width: 1440, height: 1000, x: 289, contentWidth: 1108, contextY: 37 },
  { name: 'tablet', width: 834, height: 1194, x: 20, contentWidth: 794, contextY: 92 },
  { name: 'mobile', width: 390, height: 844, x: 16, contentWidth: 358, contextY: null },
] as const

for (const route of HEADER_ROUTES) {
  for (const layout of layouts) {
    test(`settings shell ${route.kind} ${layout.name}: context, profile and section navigation`, async ({
      page,
    }, info) => {
      await page.setViewportSize(layout)
      const fixture = await settingsHeaderFixture(page, route.kind)
      try {
        await page.goto(route.path)
        await expect(
          page.getByRole('heading', { name: 'Настройки', exact: true, level: 1 }),
        ).toBeVisible()
        await expect(
          page.getByRole('heading', { name: route.title, exact: true, level: 2 }),
        ).toBeVisible()
        const profile =
          layout.name === 'mobile'
            ? page.locator('.package-profile')
            : page.getByTestId('settings-shell-context')
        await expect(profile).toContainText(/Все точки/)
        await expect(profile).toContainText(/· \d{2}:\d{2} МСК/)
        await expect(profile.getByRole('button', { name: 'Выйти' })).toBeVisible()
        await expect(page.locator(shellAccount)).toHaveCount(0)
        const assets = await readySettingsHeader(page)
        expect(
          assets.assets.some((asset) => asset.path.includes(`settings-${layout.name}-background`)),
        ).toBe(true)
        const geometry = await settingsV2HeaderGeometry(page)
        await info.attach('settings-header-geometry', {
          body: JSON.stringify({ route, layout, geometry, assets }, null, 2),
          contentType: 'application/json',
        })
        expect(geometry.document.width).toBe(layout.width)
        expect(geometry.title.x).toBe(layout.x)
        expect(geometry.title.width).toBe(layout.contentWidth)
        const interval = layout.name === 'mobile' ? 16 : 20

        if (layout.name === 'desktop') {
          expect(geometry.appbar.visible).toBe(false)
        } else {
          expect(geometry.appbar).toMatchObject({
            x: layout.x,
            y: 16,
            width: layout.contentWidth,
            height: 64,
            visible: true,
          })
        }
        if (layout.contextY === null) {
          expect(geometry.shellHeader.visible).toBe(false)
          expect(geometry.profile.visible).toBe(true)
          expect(geometry.title.y - geometry.appbar.bottom).toBe(interval)
          expect(geometry.selector).toMatchObject({ height: 48, visible: true })
          expect(geometry.tabs.visible).toBe(false)
        } else {
          expect(geometry.shellHeader).toMatchObject({
            x: layout.x,
            y: layout.contextY,
            width: layout.contentWidth,
            height: 44,
            visible: true,
          })
          expect(geometry.profile.visible).toBe(false)
          expect(geometry.title.y - geometry.shellHeader.bottom).toBe(interval)
          expect(geometry.tabs).toMatchObject({ height: 56, visible: true })
          expect(geometry.selector.visible).toBe(false)
          await expect(
            page.getByRole('navigation', { name: 'Разделы настроек' }).getByRole('link'),
          ).toHaveCount(5)
        }
        const navigation = layout.name === 'mobile' ? geometry.selector : geometry.tabs
        expect(navigation.y - geometry.title.bottom).toBe(interval)
        expect(geometry.titleHeader.y - navigation.bottom).toBe(interval)
        expect(geometry.firstSection.y - geometry.titleHeader.bottom).toBe(interval)
      } finally {
        fixture.dispose()
      }
    })
  }

  test(`settings shell ${route.kind} desktop: real overlay keeps the background and sends no writes`, async ({
    page,
  }, info) => {
    await page.setViewportSize(layouts[0])
    const fixture = await settingsHeaderFixture(page, route.kind)
    try {
      await page.goto(route.path)
      await expect(
        page.getByRole('heading', { name: route.title, exact: true, level: 2 }),
      ).toBeVisible()
      await readySettingsHeader(page)
      const before = await settingsV2HeaderGeometry(page)
      await openHeaderOverlay(page, route.kind)
      const overlay = await settingsV2HeaderGeometry(page)
      await info.attach('overlay-header-geometry', {
        body: JSON.stringify({ route, before, overlay }, null, 2),
        contentType: 'application/json',
      })
      expect(overlay.shellHeader).toEqual(before.shellHeader)
      expect(overlay.shellHeader).toMatchObject({ x: 289, y: 37, width: 1108, height: 44 })
      await expect(page.locator(shellAccount)).toHaveCount(0)
      expect(overlay.title).toEqual(before.title)
      expect(overlay.dialogs).toHaveLength(1)
      expect(fixture.writes()).toHaveLength(0)
      await page.getByRole('dialog').getByRole('button', { name: 'Отмена', exact: true }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect((await settingsV2HeaderGeometry(page)).shellHeader).toEqual(before.shellHeader)
    } finally {
      fixture.dispose()
    }
  })
}

test('settings shell phone section menu closes and restores focus before navigation', async ({
  page,
}) => {
  await page.setViewportSize(layouts[2])
  const fixture = await settingsHeaderFixture(page, 'notifications')
  try {
    await page.goto('/settings/notifications')
    const selector = page.getByRole('button', { name: 'Раздел настроек: Уведомления' })
    await expect(selector).toBeVisible()
    const menu = page.getByRole('dialog', { name: 'Разделы настроек' })
    const close = menu.getByRole('button', { name: 'Закрыть', exact: true })
    await selector.press('Enter')
    await expect(close).toBeFocused()
    await expect(menu.getByRole('link')).toHaveCount(5)
    await page.keyboard.press('Shift+Tab')
    await expect(menu.getByRole('link', { name: 'Данные', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(close).toBeFocused()
    await close.click()
    await expect(menu).toHaveCount(0)
    await expect(selector).toBeFocused()
    await selector.press('Enter')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(selector).toBeFocused()
    await selector.press('Enter')
    await page.setViewportSize(layouts[1])
    await expect(menu).toHaveCount(0)
    const tabs = page.getByRole('navigation', { name: 'Разделы настроек' })
    const current = tabs.getByRole('link', { name: 'Уведомления', exact: true })
    await expect(current).toBeFocused()
    await current.press('End')
    await expect(tabs.getByRole('link', { name: 'Данные', exact: true })).toBeFocused()

    await page.setViewportSize(layouts[2])
    await selector.click()
    await menu.getByRole('link', { name: 'Компания и график', exact: true }).click()
    await expect(menu).toHaveCount(0)
    await expect(page).toHaveURL(/\/settings\/company$/)
    await expect(page.getByRole('heading', { name: 'Компания и график', level: 2 })).toBeFocused()
  } finally {
    fixture.dispose()
  }
})

test('settings shell manager sees only permitted sections at tablet and phone widths', async ({
  page,
}) => {
  await page.setViewportSize(layouts[1])
  await mockOwner(page, { role: 'MANAGER' })
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/settings\/notifications$/)
  const tabs = page.getByRole('navigation', { name: 'Разделы настроек', exact: true })
  await expect(tabs.getByRole('link')).toHaveText(['Уведомления', 'Данные'])
  await expect(tabs.getByRole('link', { name: 'Уведомления' })).toHaveAttribute(
    'aria-current',
    'page',
  )

  await page.setViewportSize(layouts[2])
  await page.getByRole('button', { name: 'Раздел настроек: Уведомления' }).click()
  const menu = page.getByRole('dialog', { name: 'Разделы настроек', exact: true })
  await expect(menu.getByRole('link')).toHaveText(['Уведомления', 'Данные'])
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
})

test('CSS asset readiness preserves complete SVG data and rejects a real missing background', async ({
  page,
}) => {
  const fixture = await settingsHeaderFixture(page, 'team')
  try {
    await page.goto('/settings/team')
    await expect(page.getByRole('heading', { name: 'Команда и доступ', exact: true })).toBeVisible()
    const uri = await page.evaluate(() => {
      const source =
        "<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8'><defs><filter id='r3-filter'><feGaussianBlur stdDeviation='0'/></filter></defs><rect width='8' height='8' fill='blue' filter='url(#r3-filter)'/></svg>"
      const uri = 'data:image/svg+xml,' + encodeURIComponent(source)
      const probe = document.createElement('div')
      probe.id = 'r3-css-asset-probe'
      probe.style.cssText = 'position:fixed;top:0;left:0;width:8px;height:8px'
      probe.style.backgroundImage = 'url("' + uri + '"), url("#r3-local-filter")'
      document.body.append(probe)
      return uri
    })
    const ready = await readySettingsHeader(page)
    expect(ready.assets).toContainEqual({ path: new URL(uri).pathname, width: 8, height: 8 })
    expect(ready.assets.some((asset) => asset.path.includes('/%23r3-filter'))).toBe(false)

    await page.route('**/r3-missing-evidence.svg', (route) =>
      route.fulfill({ status: 404, body: '' }),
    )
    await page.evaluate(() => {
      const missing = document.createElement('div')
      missing.id = 'r3-missing-css-probe'
      missing.style.cssText = 'position:fixed;top:10px;left:0;width:8px;height:8px'
      missing.style.backgroundImage = 'url("/r3-missing-evidence.svg")'
      document.body.append(missing)
    })
    await expect(page.locator('#r3-missing-css-probe')).toHaveCSS(
      'background-image',
      /r3-missing-evidence\.svg/,
    )
    await expect(readySettingsHeader(page)).rejects.toThrow(/EncodingError|decode|Loading error/)
  } finally {
    fixture.dispose()
  }
})
