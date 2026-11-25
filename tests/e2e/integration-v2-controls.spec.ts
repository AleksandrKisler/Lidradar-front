import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { keepEventStreamOpen, mockOwner } from './fixtures/api'
import { cssAssetUrls } from './fixtures/css-asset-urls'

const clock = '2026-10-25T11:30:00Z'
const locationId = '01990000-0000-7000-8000-000000000201'
const sourceId = '01990000-0000-7000-8000-000000000901'
const artifact = process.env.INTEGRATION_CONTROLS_ARTIFACT_DIR
// Filled credentials are never persisted by automatic failure artifacts.
test.use({
  locale: 'ru-RU',
  timezoneId: 'Europe/Moscow',
  trace: 'off',
  video: 'off',
  screenshot: 'off',
})

async function keyboardOpen(control: Locator) {
  await control.focus()
  await control.press('Enter')
}
async function outlinedClose(dialog: Locator) {
  const close = dialog
    .locator('header')
    .first()
    .getByRole('button', { name: 'Закрыть', exact: true })
  await expect(close).toBeVisible()
  const bounds = (await close.boundingBox())!
  expect(bounds.width).toBe(46)
  expect(bounds.height).toBe(46)
  await expect(close).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(close).toHaveCSS('border-color', 'rgb(116, 130, 152)')
  await expect(close).toHaveCSS('border-width', '1px')
  const glyph = (await close.locator('img').boundingBox())!
  expect(glyph.width).toBeCloseTo(16.24, 1)
  expect(glyph.height).toBeCloseTo(16.24, 1)
  await close.blur()
  return close
}
async function capture(page: Page, name: string, project: string) {
  if (!artifact) return
  for (const input of await page.locator('input[type="password"]').all())
    await expect(input).toBeEmpty()
  const css = await page.evaluate(async () => {
    await document.fonts.ready
    const images = [...document.images].filter((image) => {
      const r = image.getBoundingClientRect()
      return (
        image.loading !== 'lazy' ||
        (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight)
      )
    })
    await Promise.all(images.map((image) => image.decode()))
    if (!document.fonts.check('16px Inter')) throw new Error('Inter not loaded')
    return {
      baseURI: document.baseURI,
      values: [...document.querySelectorAll('*')].flatMap((el) => {
        const s = getComputedStyle(el)
        return [s.backgroundImage, s.maskImage]
      }),
    }
  })
  await page.evaluate(
    async (urls) => {
      await Promise.all(
        urls.map(async (url) => {
          const image = new Image()
          image.src = url
          await image.decode()
        }),
      )
    },
    cssAssetUrls(css.values, css.baseURI),
  )
  const reducedMotion = test.info().titlePath.includes('reduce') ? 'reduce' : 'no-preference'
  const dir = `${artifact}/${project}/${reducedMotion}`
  await mkdir(dir, { recursive: true })
  const png = await page.screenshot({ path: `${dir}/${name}.png`, animations: 'disabled' })
  const geometry = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[role="dialog"] header button, .vk-name-clear, .vk-name input, [role="dialog"] .sheet-body',
      ),
    ].map((el) => {
      const r = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      return {
        class: el.className,
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        color: s.color,
        background: s.backgroundColor,
        border: s.border,
        outline: s.outline,
        images: [...el.querySelectorAll('img')].map((image) => {
          const box = image.getBoundingClientRect()
          return {
            path: new URL(image.currentSrc || image.src).pathname,
            width: box.width,
            height: box.height,
            naturalWidth: image.naturalWidth,
            naturalHeight: image.naturalHeight,
          }
        }),
        disabled: el instanceof HTMLButtonElement && el.disabled,
      }
    }),
  )
  await writeFile(
    `${dir}/${name}.json`,
    JSON.stringify(
      {
        name,
        reducedMotion,
        viewport: page.viewportSize(),
        browser: page.context().browser()?.browserType().name(),
        version: page.context().browser()?.version(),
        clock,
        capturedAtUTC: new Date().toISOString(),
        fixture:
          'synthetic START 2/2, TG+VK; name filled; keys empty in captures; Task5 controls analogue',
        sha256: createHash('sha256').update(png).digest('hex'),
        geometry,
      },
      null,
      2,
    ),
  )
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(reducedMotion, () => {
    test.use({ reducedMotion })
    for (const [device, width, height] of [
      ['desktop', 1440, 1000],
      ['tablet', 834, 1194],
      ['mobile', 390, 844],
    ] as const) {
      test(`V2 integration controls ${device}: clear, intent and outlined close`, async ({
        page,
      }, info) => {
        test.setTimeout(60_000)
        await page.setViewportSize({ width, height })
        await mockOwner(page)
        await keepEventStreamOpen(page)
        await page.clock.setFixedTime(new Date(clock))
        const source = {
          id: sourceId,
          name: 'Telegram · Основной',
          provider: 'CONNECTED_BUSINESS_BOT',
          locationId,
          status: 'ACTIVE',
          capabilities: ['CAN_RECEIVE_MESSAGES'],
          lastEventAt: clock,
          lastSuccessAt: clock,
          lastErrorAt: null,
          lastErrorCode: null,
          createdAt: clock,
          updatedAt: clock,
        }
        const vk = {
          ...source,
          id: '01990000-0000-7000-8000-000000000902',
          name: 'Продажи Центра',
          provider: 'VK_COMMUNITY',
          vk: {
            generation: 1,
            communityId: '123',
            communityName: 'Пример',
            phase: 'READY',
            nextAction: 'SEND_TEST_MESSAGES',
            startedAt: clock,
            settingsCheckedAt: clock,
            incomingAt: null,
            outgoingAt: null,
            coverageGaps: [],
          },
        }
        let growth = false
        const posts: { clientRequestId: string; name: string }[] = []
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        await page.route('**/api/v1/integrations', (route) =>
          route.fulfill({ json: { items: [source, vk] } }),
        )
        await page.route('**/api/v1/integrations/*/health', (route) =>
          route.fulfill({ json: { ...source, checkedAt: clock } }),
        )
        await page.route('**/api/v1/locations', (route) =>
          route.fulfill({
            json: {
              items: [
                {
                  id: locationId,
                  name: 'Центр',
                  active: true,
                  timezone: 'Europe/Moscow',
                  responseThresholdMinutes: 15,
                  agreementThresholdMinutes: 120,
                  businessHours: [],
                  createdAt: clock,
                  updatedAt: clock,
                },
              ],
            },
          }),
        )
        await page.route('**/api/v1/organization/tariff', (route) =>
          route.fulfill({
            json: {
              required: false,
              assignment: {
                tariffId: growth ? 'GROWTH' : 'START',
                revision: 1,
                termsVersion: '2026-11-18.r8',
                selectedAt: clock,
              },
              sourceUsed: 2,
              sourceLimit: growth ? 4 : 2,
              locationUsed: 1,
              locationLimit: growth ? 2 : 1,
              seatUsed: 1,
              seatLimit: 2,
            },
          }),
        )
        await page.route('**/api/v1/notifications/telegram-link', (route) =>
          route.fulfill({ json: { linked: false } }),
        )
        await page.route('**/api/v1/notifications/telegram-link-token', (route) =>
          route.fulfill({
            status: 201,
            json: {
              startUrl: 'https://t.me/lidradar_e2e_bot?start=synthetic',
              expiresAt: '2026-10-25T11:45:00Z',
            },
          }),
        )
        await page.route('**/api/v1/integrations/VK_COMMUNITY/connect', async (route) => {
          const body = route.request().postDataJSON()
          posts.push({ clientRequestId: body.clientRequestId, name: body.name })
          if (posts.length === 1) await pending
          await route.abort('failed')
        })
        await page.goto('/integrations')
        const vkTrigger = page.getByRole('button', { name: 'Подключить VK', exact: true })
        await keyboardOpen(vkTrigger)
        const native = page.getByRole('dialog')
        const name = native.getByLabel('Название подключения', { exact: true })
        const clear = native.getByRole('button', {
          name: 'Очистить название подключения',
          exact: true,
        })
        await expect(name).toHaveAttribute('maxlength', '200')
        await name.fill('Запись Центра')
        const clearGlyph = (await clear.locator('img').boundingBox())!
        expect(clearGlyph.width).toBeCloseTo(16.24, 1)
        expect(clearGlyph.height).toBeCloseTo(16.24, 1)
        await name.blur()
        await capture(page, `vk-filled-${device}`, info.project.name)
        if (width < 768) {
          await native.locator('.vk-instruction').scrollIntoViewIfNeeded()
          await capture(page, `vk-native-bottom-${device}`, info.project.name)
        }
        await clear.focus()
        await page.keyboard.press('Enter')
        await expect(name).toBeEmpty()
        await expect(name).toBeFocused()
        await expect(clear).toHaveCount(0)
        expect(posts).toHaveLength(0)
        await name.fill('Я'.repeat(201))
        await expect(name).toHaveValue('Я'.repeat(200))
        await native.getByRole('button', { name: 'Отмена', exact: true }).click()
        await expect(vkTrigger).toBeFocused()

        const tgTrigger = page.getByRole('button', { name: 'Подключить Telegram', exact: true })
        await keyboardOpen(tgTrigger)
        let dialog = page.getByRole('dialog')
        let close = await outlinedClose(dialog)
        await capture(page, `tg-connect-${device}`, info.project.name)
        await dialog.getByRole('button', { name: 'Подключить', exact: true }).click()
        await expect(dialog.getByLabel('Токен бота', { exact: true })).toHaveAttribute(
          'aria-invalid',
          'true',
        )
        await capture(page, `tg-invalid-${device}`, info.project.name)
        await close.focus()
        await page.keyboard.press('Enter')
        await expect(tgTrigger).toBeFocused()
        const guideTrigger = page
          .locator(`[data-connection-id="${sourceId}"]`)
          .getByRole('button', { name: 'Инструкция', exact: true })
        await keyboardOpen(guideTrigger)
        dialog = page.getByRole('dialog', { name: 'Подключение бота', exact: true })
        close = await outlinedClose(dialog)
        await expect(dialog.locator('ol > li')).toHaveCount(16)
        await capture(page, `tg-instruction-top-${device}`, info.project.name)
        const zoomTrigger = dialog.getByRole('button', {
          name: 'Увеличить скриншот шага 1',
          exact: true,
        })
        await keyboardOpen(zoomTrigger)
        const zoom = page.getByRole('dialog', { name: /^Шаг 1\./ })
        const zoomClose = await outlinedClose(zoom)
        await zoomClose.focus()
        await page.keyboard.press('Enter')
        await expect(zoom).toHaveCount(0)
        await expect(zoomTrigger).toBeFocused()
        if (width < 768) {
          await dialog.locator('.sheet-body').evaluate((el) => {
            el.scrollTop = el.scrollHeight
          })
          await expect
            .poll(() => dialog.locator('.sheet-body').evaluate((el) => el.scrollTop))
            .toBeGreaterThan(0)
          await capture(page, `tg-instruction-bottom-${device}`, info.project.name)
        }
        await close.focus()
        await page.keyboard.press('Enter')
        await expect(guideTrigger).toBeFocused()
        const notifyTrigger = page.locator('.notifications-connect')
        await keyboardOpen(notifyTrigger)
        dialog = page.getByRole('dialog')
        close = await outlinedClose(dialog)
        await expect(dialog.getByRole('link', { name: 'Открыть бота', exact: true })).toBeVisible()
        await capture(page, `personal-notify-${device}`, info.project.name)
        await close.focus()
        await page.keyboard.press('Enter')
        await expect(notifyTrigger).toBeFocused()

        await page.goto('/settings/notifications')
        const settingsTrigger = page.getByRole('button', {
          name: 'Подключить Telegram',
          exact: true,
        })
        await keyboardOpen(settingsTrigger)
        const settings = page.getByRole('dialog', {
          name: 'Личные уведомления в Telegram',
          exact: true,
        })
        const settingsClose = await outlinedClose(settings)
        await capture(page, `personal-settings-dialog-${device}`, info.project.name)
        await settingsClose.focus()
        await page.keyboard.press('Enter')
        await expect(settingsTrigger).toBeFocused()

        growth = true
        await page.goto('/integrations')
        await page.reload()
        await keyboardOpen(vkTrigger)
        await name.fill('Неизменяемое намерение')
        await native.getByLabel('Ключ сообщества', { exact: true }).fill('synthetic-write-only-key')
        await native.getByRole('button', { name: 'Подключить', exact: true }).click()
        await expect.poll(() => posts.length).toBe(1)
        await expect(clear).toBeDisabled()
        await clear.dispatchEvent('click')
        await expect(name).toHaveValue('Неизменяемое намерение')
        await expect(name).toBeDisabled()
        await expect(native.getByLabel('Ключ сообщества', { exact: true })).toBeEmpty()
        release()
        await expect(native).toContainText('Результат запроса неизвестен')
        await expect(clear).toBeDisabled()
        await clear.dispatchEvent('click')
        await expect(name).toHaveValue('Неизменяемое намерение')
        expect(posts).toHaveLength(1)
        await native.getByLabel('Ключ сообщества', { exact: true }).fill('synthetic-retry-key')
        await native.getByRole('button', { name: 'Подключить', exact: true }).click()
        await expect.poll(() => posts.length).toBe(2)
        expect(posts[1]).toEqual(posts[0])
        await expect(native.getByLabel('Ключ сообщества', { exact: true })).toBeEmpty()
      })
    }
  })
}
