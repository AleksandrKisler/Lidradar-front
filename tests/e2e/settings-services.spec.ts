import { expect, test, type Locator, type Page } from '@playwright/test'
import { TENANT_ID } from './fixtures/api'
import { FIRST_LOCATION, refreshSettings } from './fixtures/settings-company'
import {
  CREATED_SERVICE_ID,
  SERVICE_IDS,
  settingsServicesFixture,
  type SettingsServicesFixture,
} from './fixtures/settings-services'

test.use({ locale: 'ru-RU', timezoneId: 'Europe/Moscow', reducedMotion: 'reduce' })
let fixture: SettingsServicesFixture
test.afterEach(() => fixture?.dispose())
const visible = (locator: Locator) => locator.filter({ visible: true })
const add = (page: Page) => page.getByRole('button', { name: 'Добавить услугу', exact: true })
const edit = (page: Page, name: string) =>
  visible(page.getByRole('button', { name: `Изменить услугу «${name}»`, exact: true }))
const toggle = (page: Page, name: string) =>
  visible(page.getByRole('switch', { name: `Активность услуги «${name}»`, exact: true }))
const formDialog = (page: Page) => page.getByRole('dialog')
const filter = (page: Page, name: 'Все' | 'Активные' | 'Отключённые', count?: number) =>
  page.getByRole('button', {
    name: new RegExp(`^${name}${name === 'Все' ? '(?: услуги)?' : ''}\\D*${count ?? '\\d+'}$`),
  })
async function open(page: Page) {
  await page.goto('/settings/services')
  await expect(page.getByRole('heading', { name: 'Услуги и цены', exact: true })).toBeVisible()
  await expect(toggle(page, fixture.services[0]!.name)).toBeVisible()
}
async function fill(page: Page, name = 'Мойка QA') {
  const dialog = formDialog(page)
  await dialog.locator('input[name=serviceName]').fill(name)
  await dialog.locator('select[name=serviceLocation]').selectOption(FIRST_LOCATION)
  await dialog.locator('input[name=priceFrom]').fill('1490,50')
  await dialog.locator('input[name=priceTo]').fill('')
}
async function submitTwice(page: Page) {
  await formDialog(page)
    .locator('form')
    .evaluate((form) => {
      ;(form as HTMLFormElement).requestSubmit()
      ;(form as HTMLFormElement).requestSubmit()
    })
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
}

test('M03-01: six price meanings, cents, counters and filters; reads use selected tenant', async ({
  page,
}) => {
  fixture = await settingsServicesFixture(page)
  await open(page)
  const prices = [
    /31\s000\s*₽/,
    /8\s000\s*[–—−-]\s*12\s000\s*₽/,
    /от\s*1\s500\s*₽/,
    /до\s*3\s500\s*₽/,
    /Не указана/,
    /1\s490[,.]50\s*₽/,
  ]
  for (const [index, item] of fixture.services.entries()) {
    const row = visible(
      page.locator('tr,article').filter({
        has: page.getByRole('switch', { name: `Активность услуги «${item.name}»`, exact: true }),
      }),
    )
    await expect(row).toHaveCount(1)
    await expect(row).toContainText(prices[index]!)
  }
  await expect(filter(page, 'Все', 6)).toBeVisible()
  await expect(filter(page, 'Активные', 5)).toBeVisible()
  await expect(filter(page, 'Отключённые', 1)).toBeVisible()
  await filter(page, 'Отключённые', 1).click()
  await expect(visible(page.getByRole('switch'))).toHaveCount(1)
  await expect(toggle(page, 'Удаление царапин')).toHaveAttribute('aria-checked', 'false')
  await filter(page, 'Активные', 5).click()
  await expect(visible(page.getByRole('switch'))).toHaveCount(5)
  expect(
    fixture.calls
      .filter((call) => call.method === 'GET')
      .every((call) => call.tenantId === TENANT_ID),
  ).toBe(true)
  expect(fixture.writes()).toHaveLength(0)
})

test('list pending and failure are not an empty catalog; retry and refresh keep last data', async ({
  page,
}) => {
  test.setTimeout(60_000)
  fixture = await settingsServicesFixture(page)
  fixture.hold('list')
  await page.goto('/settings/services')
  await expect(page.getByRole('status', { name: 'Загрузка услуг', exact: true })).toBeVisible()
  await expect(page.getByText(/Услуг пока нет/)).toHaveCount(0)
  fixture.failures.set('list', 500)
  fixture.release('list')
  await expect(page.getByText('Не удалось загрузить услуги', { exact: true })).toBeVisible({
    timeout: 20_000,
  })
  await expect(filter(page, 'Все', 0)).toHaveCount(0)
  await expect(page.getByText(/Услуг пока нет/)).toHaveCount(0)
  fixture.failures.clear()
  await page.getByRole('button', { name: /Повторить/ }).click()
  await expect(toggle(page, 'Полировка кузова')).toBeVisible()
  fixture.hold('list')
  await refreshSettings(page)
  await expect(toggle(page, 'Полировка кузова')).toBeVisible()
  await expect(page.getByRole('status', { name: 'Загрузка услуг', exact: true })).toHaveCount(0)
  fixture.release('list')
  await expect(filter(page, 'Все', 6)).toBeVisible()
  fixture.failures.set('list', 500)
  await refreshSettings(page)
  await expect(page.getByRole('alert').filter({ hasText: /не удалось|не обнов/i })).toBeVisible({
    timeout: 20_000,
  })
  await expect(toggle(page, 'Полировка кузова')).toBeVisible()
  await expect(filter(page, 'Все', 6)).toBeVisible()
  await expect(page.getByText(/Услуг пока нет/)).toHaveCount(0)
})

test(`M03-02/03: service retains its position after catalog refresh`, async ({
  page,
  browser,
}, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1000]

  test.skip(info.project.name !== 'chromium', 'One Chromium run owns the explicit viewport matrix')
  await page.setViewportSize({ width, height })
  fixture = await settingsServicesFixture(page)
  const listPath = /\/api\/v1\/services(?:\?.*)?$/
  await page.route(listPath, async (route) => {
    if (route.request().method() === 'GET') {
      // Model the API order on every read, including those triggered by a write.
      fixture.services.sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          a.name.trim().toLowerCase().localeCompare(b.name.trim().toLowerCase(), 'ru'),
      )
    }
    await route.fallback()
  })
  const switches = page.locator('[role="switch"]:visible')
  const switchLabel = (name: string) => `Активность услуги «${name}»`
  const catalogOrder = () =>
    switches.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
  const middle = 'Полировка кузова'
  const renamed = 'Абразивная полировка кузова'
  const disable = async () => {
    await toggle(page, middle).click()
    await formDialog(page).getByRole('button', { name: 'Отключить', exact: true }).click()
  }
  const capture = async (state: string) => {
    if (!process.env.SERVICES_ORDER_EVIDENCE) return
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({
      path: info.outputPath(`services-${width}-${state}.png`),
      fullPage: true,
    })
  }

  await open(page)
  const originalOrder = await catalogOrder()
  expect(originalOrder).toHaveLength(6)
  expect(originalOrder.slice(1, 4)).toEqual(
    ['Комплексная мойка', middle, 'Предпродажный осмотр'].map(switchLabel),
  )
  await disable()
  await expect(formDialog(page)).not.toBeVisible()
  await expect(toggle(page, middle)).not.toBeChecked()
  await expect(filter(page, 'Активные', 4)).toBeVisible()
  await expect(filter(page, 'Отключённые', 2)).toBeVisible()
  await expect.poll(catalogOrder).toEqual(originalOrder)
  await noOverflow(page)
  await capture('disabled')

  if (width === 1440) {
    await toggle(page, middle).click()
    await expect(toggle(page, middle)).toBeChecked()
    await expect(filter(page, 'Активные', 5)).toBeVisible()
    await expect(filter(page, 'Отключённые', 1)).toBeVisible()
    await expect.poll(catalogOrder).toEqual(originalOrder)

    await filter(page, 'Активные', 5).click()
    const activeOrder = await catalogOrder()
    await disable()
    await expect(formDialog(page)).not.toBeVisible()
    await expect(toggle(page, middle)).toHaveCount(0)
    await expect(filter(page, 'Активные', 4)).toBeVisible()
    await expect(filter(page, 'Отключённые', 2)).toBeVisible()
    await expect
      .poll(catalogOrder)
      .toEqual(activeOrder.filter((label) => label !== switchLabel(middle)))

    await filter(page, 'Все', 6).click()
    await toggle(page, middle).click()
    await expect(toggle(page, middle)).toBeChecked()
    await edit(page, middle).click()
    await formDialog(page).locator('input[name=serviceName]').fill(renamed)
    await formDialog(page).getByRole('button', { name: 'Сохранить услугу', exact: true }).click()
    await formDialog(page).getByRole('button', { name: 'ОК', exact: true }).click()
    await expect(toggle(page, renamed)).toBeChecked()
    await expect
      .poll(catalogOrder)
      .toEqual(
        originalOrder.map((label) =>
          label === switchLabel(middle) ? switchLabel(renamed) : label,
        ),
      )
    await capture('renamed')

    const created = 'Коврики'
    const renamedOrder = await catalogOrder()
    await add(page).click()
    await formDialog(page).locator('input[name=serviceName]').fill(created)
    await formDialog(page).getByRole('button', { name: 'Добавить услугу', exact: true }).click()
    await formDialog(page).getByRole('button', { name: 'ОК', exact: true }).click()
    await expect
      .poll(catalogOrder)
      .toEqual([renamedOrder[0], switchLabel(created), ...renamedOrder.slice(1)])
  }
  if (process.env.SERVICES_ORDER_EVIDENCE) {
    console.log(
      `${width}×${height}, Chromium ${browser.version()}, device scale ${await page.evaluate(() => window.devicePixelRatio)}`,
    )
  }
})

test('empty catalog differs from empty filtered result', async ({ page }) => {
  fixture = await settingsServicesFixture(page, { empty: true })
  await page.goto('/settings/services')
  await expect(page.getByText(/Услуг пока нет/)).toBeVisible()
  await expect(add(page)).toBeEnabled()
  fixture.services.push({
    id: SERVICE_IDS[0]!,
    name: 'Только активная',
    normalizedName: 'только активная',
    locationId: null,
    priceFrom: null,
    priceTo: null,
    currency: 'RUB',
    active: true,
    createdAt: '',
    updatedAt: '',
  })
  await page.reload()
  await filter(page, 'Отключённые', 0).click()
  await expect(page.getByText('В этом фильтре услуг нет.', { exact: true })).toBeVisible()
  await expect(page.getByText(/Услуг пока нет/)).toHaveCount(0)
  expect(fixture.writes()).toHaveLength(0)
})

test('M03-01/02: create holds busy close paths, known error preserves draft, retry success edits response ID', async ({
  page,
}) => {
  fixture = await settingsServicesFixture(page)
  await open(page)
  await add(page).click()
  await fill(page)
  fixture.hold('create')
  fixture.failures.set('create', 422)
  await submitTwice(page)
  await expect.poll(() => fixture.writes('POST').length).toBe(1)
  const dialog = formDialog(page)
  for (const field of await dialog.locator('input,select').all()) await expect(field).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.mouse.click(2, 2)
  await expect(dialog).toBeVisible()
  fixture.release('create')
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.locator('input[name=serviceName]')).toHaveValue('Мойка QA')
  expect(fixture.writes('POST')).toHaveLength(1)
  fixture.failures.delete('create')
  await dialog.getByRole('button', { name: 'Повторить сохранение', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'ОК', exact: true })).toBeVisible()
  await expect(dialog.locator('input,select,form')).toHaveCount(0)
  expect(fixture.writes('POST')).toHaveLength(2)
  expect(fixture.writes('POST')[1]).toEqual(fixture.writes('POST')[0])
  expect(fixture.writes('POST')[0]?.body).toEqual({
    name: 'Мойка QA',
    locationId: FIRST_LOCATION,
    priceFrom: '1490.50',
    priceTo: null,
    currency: 'RUB',
  })
  expect(fixture.services.filter((item) => item.name === 'Мойка QA')).toHaveLength(1)
  await dialog.getByRole('button', { name: 'Изменить услугу', exact: true }).click()
  await expect(dialog.locator('input[name=serviceName]')).toHaveValue('Мойка QA')
  await dialog.locator('input[name=priceFrom]').fill('')
  await dialog.locator('form').evaluate((form) => (form as HTMLFormElement).requestSubmit())
  await expect(dialog.getByRole('button', { name: 'ОК', exact: true })).toBeVisible()
  expect(fixture.writes('POST')).toHaveLength(2)
  expect(fixture.writes('PATCH')).toHaveLength(1)
  expect(fixture.writes('PATCH')[0]).toMatchObject({
    path: `/api/v1/services/${CREATED_SERVICE_ID}`,
    tenantId: TENANT_ID,
    body: { priceFrom: null, priceTo: null },
  })
  await dialog.getByRole('button', { name: 'ОК', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(filter(page, 'Все', 7)).toBeVisible()
})

test('M03-02: edit busy locks and known rejection preserve values, retry updates same ID once', async ({
  page,
}) => {
  fixture = await settingsServicesFixture(page)
  await open(page)
  await edit(page, 'Полировка кузова').click()
  const dialog = formDialog(page)
  await dialog.locator('input[name=priceTo]').fill('32000')
  fixture.hold('update')
  fixture.failures.set('update', 400)
  await submitTwice(page)
  await expect.poll(() => fixture.writes('PATCH').length).toBe(1)
  await expect(dialog.locator('input[name=priceTo]')).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  fixture.release('update')
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.locator('input[name=priceTo]')).toHaveValue('32000')
  expect(fixture.services[0]?.priceTo).toBe('31000.00')
  fixture.failures.delete('update')
  await dialog.getByRole('button', { name: 'Повторить сохранение', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'ОК', exact: true })).toBeVisible()
  expect(fixture.writes('PATCH')).toHaveLength(2)
  expect(fixture.writes('PATCH')[1]).toEqual(fixture.writes('PATCH')[0])
  expect(fixture.writes('PATCH')[1]).toMatchObject({
    path: `/api/v1/services/${SERVICE_IDS[0]}`,
    tenantId: TENANT_ID,
    body: { priceFrom: '31000.00', priceTo: '32000.00' },
  })
  expect(fixture.writes('POST')).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(edit(page, 'Полировка кузова')).toBeFocused()
})

for (const failure of ['network', 500] as const) {
  test(`M03-01: unknown POST ${failure} never becomes success or another POST`, async ({
    page,
  }) => {
    fixture = await settingsServicesFixture(page)
    await open(page)
    fixture.failures.set('create', failure)
    await add(page).click()
    await fill(page)
    await submitTwice(page)
    const dialog = formDialog(page)
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'ОК', exact: true })).toHaveCount(0)
    await expect(dialog.locator('input[name=serviceName]')).toHaveValue('Мойка QA')
    await submitTwice(page)
    expect(fixture.writes('POST')).toHaveLength(1)
    expect(fixture.services).toHaveLength(6)
  })
}

test('M03-03: cancel sends nothing; disable error/retry, counts, disappearing row focus and reactivation', async ({
  page,
}) => {
  fixture = await settingsServicesFixture(page)
  await open(page)
  await filter(page, 'Активные', 5).click()
  await toggle(page, 'Полировка кузова').click()
  const dialog = page.getByRole('dialog', { name: 'Отключить услугу?', exact: true })
  await dialog.getByRole('button', { name: 'Оставить активной', exact: true }).click()
  expect(fixture.writes()).toHaveLength(0)
  await expect(toggle(page, 'Полировка кузова')).toHaveAttribute('aria-checked', 'true')
  await toggle(page, 'Полировка кузова').click()
  fixture.hold('deactivate')
  fixture.failures.set('deactivate', 500)
  await dialog.getByRole('button', { name: 'Отключить', exact: true }).click()
  await expect.poll(() => fixture.writes('DELETE').length).toBe(1)
  await expect(dialog.getByRole('button', { name: 'Отключаем…', exact: true })).toBeDisabled()
  await expect(
    dialog.getByRole('button', { name: 'Оставить активной', exact: true }),
  ).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  fixture.release('deactivate')
  await expect(dialog.getByRole('alert')).toBeVisible()
  expect(fixture.services[0]?.active).toBe(true)
  fixture.failures.delete('deactivate')
  await dialog.getByRole('button', { name: 'Повторить отключение', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(toggle(page, 'Полировка кузова')).toHaveCount(0)
  await expect(filter(page, 'Активные', 4)).toBeVisible()
  await expect(filter(page, 'Отключённые', 2)).toBeVisible()
  expect(
    await page.evaluate(() => {
      const focused = document.activeElement as HTMLElement | null
      return (
        !!focused &&
        focused !== document.body &&
        focused.isConnected &&
        !focused.closest('[inert],[hidden]')
      )
    }),
  ).toBe(true)
  await filter(page, 'Отключённые', 2).click()
  await toggle(page, 'Полировка кузова').click()
  await expect(toggle(page, 'Полировка кузова')).toHaveCount(0)
  await expect(filter(page, 'Активные', 5)).toBeVisible()
  expect(fixture.writes('PATCH')).toHaveLength(1)
  expect(fixture.writes('PATCH')[0]).toMatchObject({
    path: `/api/v1/services/${SERVICE_IDS[0]}`,
    tenantId: TENANT_ID,
    body: { active: true },
  })
  expect(fixture.writes('DELETE')).toHaveLength(2)
  expect(
    fixture
      .writes('DELETE')
      .every((call) => call.tenantId === TENANT_ID && call.path.endsWith(SERVICE_IDS[0]!)),
  ).toBe(true)
})

test('MANAGER direct URL cannot read or mutate the owner service catalog', async ({ page }) => {
  fixture = await settingsServicesFixture(page, { role: 'MANAGER' })
  await page.goto('/settings/services')
  await expect(page.getByText('Раздел недоступен', { exact: true })).toBeVisible()
  await expect(add(page)).toHaveCount(0)
  expect(fixture.calls).toHaveLength(0)
})

test('импорт прайса · шаблон и закрытие сохраняют фильтр услуг', async ({ page, browserName }) => {
  await page.setViewportSize(
    browserName === 'chromium' ? { width: 1440, height: 1100 } : { width: 390, height: 844 },
  )
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.abort(),
  )
  fixture = await settingsServicesFixture(page)
  await open(page)
  const inactive = filter(page, 'Отключённые', 1)
  await inactive.click()
  const trigger = page.getByRole('button', { name: 'Загрузить прайс', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Загрузить прайс', exact: true })
  await trigger.click()
  await expect(dialog.getByRole('heading', { name: 'Выберите файл с прайсом' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('I01-file.png') })

  await dialog.getByRole('button', { name: 'Посмотреть шаблон' }).click()
  await expect(dialog.getByRole('heading', { name: 'Шаблон прайса' })).toBeFocused()
  await expect(dialog.getByRole('table').getByRole('row')).toHaveCount(4)
  await expect(dialog.getByRole('table')).toContainText('8000–12000')
  const download = dialog.getByRole('link', { name: 'Скачать XLSX' })
  await expect(download).toHaveAttribute('download', '')
  const templateResponse = await page.request.get('/templates/service-price-list.xlsx')
  expect(templateResponse.ok()).toBe(true)
  expect((await templateResponse.body()).subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 3, 4]))
  await page.screenshot({ path: test.info().outputPath('I02-template.png') })
  await dialog.getByRole('button', { name: 'К выбору файла' }).click()
  await expect(dialog.getByText('Файл не выбран')).toBeVisible()
  for (const close of ['Закрыть импорт', 'Назад', 'Escape']) {
    if (close === 'Escape') await page.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: close, exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(inactive).toHaveAttribute('aria-pressed', 'true')
    if (close !== 'Escape') await trigger.click()
  }
  expect(fixture.writes()).toHaveLength(0)
})

test('импорт прайса · планшет, доступ к шаблону без боковой прокрутки', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium')
  await page.setViewportSize({ width: 834, height: 1194 })
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.abort(),
  )
  fixture = await settingsServicesFixture(page)
  await open(page)
  await page.getByRole('button', { name: 'Загрузить прайс', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Загрузить прайс', exact: true })
  await expect(dialog.getByRole('button', { name: 'Выбрать файл' })).toBeVisible()
  await noOverflow(page)
  await page.screenshot({ path: test.info().outputPath('I01-file.png') })
  await dialog.getByRole('button', { name: 'Посмотреть шаблон' }).click()
  await expect(dialog.getByRole('link', { name: 'Скачать XLSX' })).toBeVisible()
  await noOverflow(page)
  await page.screenshot({ path: test.info().outputPath('I02-template.png') })
})
