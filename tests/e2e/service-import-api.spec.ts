import { writeFile } from 'node:fs/promises'
import { expect, test, type Page, type Route } from '@playwright/test'
import { mockOwner, TENANT_ID } from './fixtures/api'
import { settingsServicesFixture } from './fixtures/settings-services'

const operationId = '01990000-0000-7000-8000-00000000f101'
const serviceId = '01990000-0000-7000-8000-00000000f102'
const planHash = 'd'.repeat(64)
const postPath = '**/api/v1/services/imports/previews'
const confirmPath = `**/api/v1/services/imports/previews/${operationId}/confirm`
const operationPath = `**/api/v1/services/imports/operations/${operationId}`
const price = { priceFrom: '100.00', priceTo: '100.00' }
const name = 'Услуга из прайса'
const change = {
  row: 2,
  action: 'CREATE',
  serviceId,
  name,
  currency: 'RUB',
  active: true,
  before: null,
  after: price,
}
const importedService = {
  id: serviceId,
  locationId: null,
  name,
  normalizedName: name.toLowerCase(),
  ...price,
  currency: 'RUB',
  active: true,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-01T12:00:00Z',
}
const selection = {
  state: 'NEEDS_SELECTION',
  scope: 'ALL_LOCATIONS',
  selectionToken: 'selection-token',
  selectionExpiresAt: '2028-01-01T12:00:00Z',
  format: 'CSV',
  choice: {
    field: 'NAME',
    columns: [
      { column: 1, header: 'Услуга' },
      { column: 2, header: 'Название' },
    ],
  },
}
const ready = {
  state: 'READY',
  scope: 'ALL_LOCATIONS',
  previewId: operationId,
  planHash,
  expiresAt: '2028-01-01T12:00:00Z',
  source: {
    format: 'CSV',
    csv: { encoding: 'UTF_8', delimiter: 'SEMICOLON' },
    headerRow: 1,
    columns: {
      name: { column: 1, header: 'Услуга' },
      price: { column: 3, header: 'Цена' },
      currency: null,
    },
  },
  summary: { create: 1, update: 0, skipped: 0, error: 0 },
  rows: [
    {
      row: 2,
      action: 'CREATE',
      name,
      currency: 'RUB',
      active: true,
      priceIntent: 'SET',
      before: null,
      after: price,
    },
  ],
  issues: [],
  localCopiesByName: {},
}
const succeeded = {
  status: 'SUCCEEDED',
  operationId,
  acceptedAt: '2026-12-01T12:00:00Z',
  finishedAt: '2026-12-01T12:00:01Z',
  resultExpiresAt: '2028-01-01T12:00:00Z',
  result: { source: { format: 'CSV' }, created: 1, updated: 0, skipped: 0, changes: [change] },
}
const json = (route: Route, status: number, body: unknown, headers?: Record<string, string>) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
    ...(headers ? { headers } : {}),
  })
const error = (code: string) => ({
  error: { code, message: code, traceId: 'service-import-fixture' },
})
const launcher = (page: Page) => page.getByRole('button', { name: 'Загрузить прайс', exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Загрузить прайс', exact: true })

test.beforeEach(async ({ page, browserName }) => {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.abort(),
  )
  await page.setViewportSize(
    browserName === 'chromium' ? { width: 1440, height: 1100 } : { width: 390, height: 844 },
  )
})

async function upload(page: Page) {
  const file = test.info().outputPath('actual.csv')
  await writeFile(file, `Услуга;Название;Цена\n${name};;100`)
  await launcher(page).click()
  await dialog(page).locator('input[type=file]').setInputFiles(file)
}

async function confirm(page: Page) {
  const action = dialog(page).getByRole('button', { name: 'Подтвердить импорт', exact: true })
  await action.click()
  await action.click()
}

test('импорт API · multipart с уточнением, один replay с исходным ключом и ссылка на итог', async ({
  page,
}) => {
  const fixture = await settingsServicesFixture(page)
  try {
    await page.addInitScript(() => {
      const uploads: {
        file: string
        filename: string
        selectionType?: string
        selection?: string
      }[] = []
      Object.assign(window, { serviceImportUploads: uploads })
      const originalFetch = window.fetch
      window.fetch = async (input, init) => {
        if (input instanceof Request && new URL(input.url).pathname.endsWith('/imports/previews')) {
          const form = await input.clone().formData()
          const file = form.get('file')
          const selection = form.get('selection')
          if (file instanceof File) {
            uploads.push({
              filename: file.name,
              file: await file.text(),
              ...(selection instanceof Blob
                ? { selectionType: selection.type, selection: await selection.text() }
                : {}),
            })
          }
        }
        return originalFetch(input, init)
      }
    })
    let uploads = 0
    let applied = false
    let readonlyLink = false
    const calls: string[] = []
    const keys: string[] = []
    await page.route(postPath, async (route) => {
      const request = route.request()
      const headers = request.headers()
      expect(request.method()).toBe('POST')
      expect(headers['x-tenant-id']).toBe(TENANT_ID)
      expect(headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
      uploads++
      if (uploads === 1) return json(route, 200, selection)
      return json(route, 200, ready)
    })
    await page.route(confirmPath, (route) => {
      calls.push('POST')
      expect(route.request().postDataJSON()).toEqual({ planHash })
      keys.push(route.request().headers()['idempotency-key']!)
      if (keys.length === 1) return json(route, 503, error('UNAVAILABLE'), { 'Retry-After': '1' })
      expect(keys[1]).toBe(keys[0])
      applied = true
      fixture.services.unshift(importedService)
      return json(
        route,
        202,
        {
          status: 'PENDING',
          operationId,
          acceptedAt: succeeded.acceptedAt,
        },
        { Location: `/api/v1/services/imports/operations/${operationId}`, 'Retry-After': '1' },
      )
    })
    await page.route(operationPath, (route) => {
      calls.push('GET')
      expect(route.request().headers()['idempotency-key']).toBeUndefined()
      expect(route.request().headers()['x-tenant-id']).toBe(TENANT_ID)
      return applied || readonlyLink
        ? json(route, 200, succeeded)
        : json(route, 404, error('NOT_FOUND'))
    })

    await page.goto('/settings/services')
    await upload(page)
    await expect(dialog(page).getByRole('heading', { name: 'Уточните колонки' })).toBeVisible()
    await dialog(page).getByRole('radio', { name: 'Услуга', exact: true }).check()
    await dialog(page).getByRole('button', { name: 'Проверить прайс' }).click()
    await expect(dialog(page).getByText('actual.csv', { exact: true })).toBeVisible()
    await expect(dialog(page).getByText(name, { exact: true })).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('I03-preview.png') })
    expect(await page.evaluate(() => Reflect.get(window, 'serviceImportUploads'))).toEqual([
      {
        filename: 'actual.csv',
        file: `Услуга;Название;Цена
${name};;100`,
      },
      {
        filename: 'actual.csv',
        file: `Услуга;Название;Цена
${name};;100`,
        selectionType: 'application/json',
        selection: '{"selectionToken":"selection-token","columns":{"name":1}}',
      },
    ])
    await confirm(page)
    await expect(dialog(page).getByRole('heading', { name: 'Прайс импортирован' })).toBeVisible()
    await expect(
      dialog(page).getByRole('button', { name: 'Скопировать ссылку на итог' }),
    ).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('I09-result.png') })
    expect(calls).toEqual(['POST', 'GET', 'POST', 'GET'])
    await dialog(page).getByRole('button', { name: 'К услугам' }).click()
    await expect(
      page.getByRole('switch', { name: `Активность услуги «${name}»` }).filter({ visible: true }),
    ).toBeVisible()

    await page.reload()
    await launcher(page).click()
    await expect(dialog(page).getByRole('heading', { name: 'Прайс импортирован' })).toBeVisible()
    await expect(dialog(page).getByText('actual.csv', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Закрыть импорт' }).click()
    readonlyLink = true
    await page.goto(`/settings/services?importResult=${operationId}`)
    await expect(dialog(page).getByRole('heading', { name: 'Прайс импортирован' })).toBeVisible()
    expect(keys).toHaveLength(2)
  } finally {
    fixture.dispose()
  }
})

test('импорт API · ответ на шаге 04 перечитывает каталог и оставляет переход отдельной кнопке', async ({
  page,
}) => {
  await mockOwner(page, { emptyServiceCatalog: true })
  let applied = false
  await page.route('**/api/v1/services', (route) =>
    json(route, 200, { items: applied ? [importedService] : [] }),
  )
  const onboardingPath = '**/api/v1/organization/onboarding'
  const initialRead = page.waitForResponse(
    (response) =>
      response.ok() && new URL(response.url()).pathname === '/api/v1/organization/onboarding',
  )
  await page.route(postPath, (route) => json(route, 200, ready))
  await page.route(confirmPath, (route) => {
    applied = true
    return json(route, 200, succeeded)
  })
  await page.goto('/onboarding/services')
  const initial = await (await initialRead).json()
  await page.route(onboardingPath, (route) =>
    json(
      route,
      200,
      applied
        ? {
            ...initial,
            nextStep: 'CHANNEL',
            steps: initial.steps.map((step: { key: string }) =>
              step.key === 'SERVICES' ? { ...step, done: true } : step,
            ),
            facts: { ...initial.facts, activeServices: 1 },
          }
        : initial,
    ),
  )
  await upload(page)
  await confirm(page)
  await expect(dialog(page).getByRole('heading', { name: 'Прайс импортирован' })).toBeVisible()
  await dialog(page).getByRole('button', { name: 'К услугам' }).click()
  await expect(page).toHaveURL(/\/onboarding\/services$/)
  await expect(page.getByText(name, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click()
  await expect(page).toHaveURL(/\/onboarding\/channel$/)
})

test('импорт API · конфликт ручного сохранения оставляет черновик и открывает добавленную услугу', async ({
  page,
}) => {
  const fixture = await settingsServicesFixture(page)
  try {
    let writes = 0
    await page.route('**/api/v1/services', (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      writes++
      fixture.services.push(importedService)
      return json(route, 409, {
        error: {
          code: 'CONFLICT',
          message: '',
          traceId: 'service-import-manual',
          details: { reason: 'SERVICE_IMPORT_CONCURRENT_CREATE', serviceId },
        },
      })
    })
    await page.goto('/settings/services')
    await page.getByRole('button', { name: 'Добавить услугу', exact: true }).click()
    const form = page.getByRole('dialog')
    const input = form.getByRole('textbox', { name: 'Название услуги' })
    await input.fill(name)
    await form.getByRole('button', { name: 'Добавить услугу', exact: true }).click()
    await expect(
      form.getByText(`Импорт уже добавил услугу «${name}».`, { exact: false }),
    ).toBeVisible()
    await form.getByRole('button', { name: 'Открыть услугу' }).click()
    await expect(form.getByRole('heading', { name })).toBeFocused()
    await form.getByRole('button', { name: 'Вернуться к форме' }).click()
    await expect(input).toHaveValue(name)
    await expect(input).toBeFocused()
    expect(writes).toBe(1)
  } finally {
    fixture.dispose()
  }
})

for (const [width, height] of [
  [1440, 1100],
  [834, 1194],
  [390, 844],
] as const) {
  test(`импорт API · I08 и I16 при ширине ${width}`, async ({ page, browserName }) => {
    test.skip(browserName !== (width === 390 ? 'webkit' : 'chromium'))
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            Reflect.set(window, 'copiedImportResult', text)
          },
        },
      })
    })
    const fixture = await settingsServicesFixture(page)
    try {
      const changes = [
        { ...change, name: 'Чистка ковриков', after: { priceFrom: '1500.50', priceTo: '1500.50' } },
        {
          ...change,
          row: 3,
          name: 'Химчистка',
          serviceId: '01990000-0000-7000-8000-00000000f103',
          after: { priceFrom: '8000.00', priceTo: '12000.00' },
        },
        {
          ...change,
          row: 4,
          name: 'Озонация',
          serviceId: '01990000-0000-7000-8000-00000000f104',
          after: { priceFrom: null, priceTo: null },
        },
      ]
      await page.route(postPath, (route) =>
        json(route, 200, {
          ...ready,
          summary: { create: 3, update: 0, skipped: 1, error: 0 },
          rows: [
            ...changes.map(({ row, action, name, currency, active, before, after }) => ({
              row,
              action,
              name,
              currency,
              active,
              before,
              after,
              priceIntent: 'SET',
            })),
            { row: 5, action: 'DUPLICATE', name: 'Чистка ковриков', duplicateOfRow: 2 },
          ],
        }),
      )
      await page.route(confirmPath, (route) =>
        json(route, 200, {
          ...succeeded,
          result: { ...succeeded.result, created: 3, skipped: 1, changes },
        }),
      )

      await page.goto('/settings/services')
      await upload(page)
      const modal = dialog(page)
      const footer = modal.locator('footer')
      const replace = footer.getByRole('button', { name: 'Заменить файл' })
      const review = footer.getByRole('button', { name: 'Подтвердить импорт' })
      await expect(footer.getByRole('button')).toHaveCount(2)
      await expect(replace).toBeVisible()
      await expect(review).toBeVisible()
      const replaceBox = (await replace.boundingBox())!
      const reviewBox = (await review.boundingBox())!
      expect(Math.abs(replaceBox.y - reviewBox.y)).toBeLessThan(1)
      expect(replaceBox.x + replaceBox.width).toBeLessThan(reviewBox.x)
      await page.screenshot({ path: test.info().outputPath('I08-preview.png') })

      const back = modal.getByRole('button', { name: 'Назад', exact: true })
      await expect(footer.getByRole('button', { name: 'Назад' })).toHaveCount(0)
      await back.focus()
      await page.keyboard.press('Enter')
      const exit = page.getByRole('dialog', { name: 'Закрыть импорт без сохранения?' })
      await expect(exit.getByRole('button', { name: 'Остаться', exact: true })).toBeFocused()
      await exit.getByRole('button', { name: 'Остаться', exact: true }).click()
      await expect(back).toBeFocused()

      await review.click()
      const toPreview = footer.getByRole('button', { name: 'К предпросмотру' })
      await expect(toPreview).toBeVisible()
      await page.screenshot({ path: test.info().outputPath('I13-confirm.png') })
      await toPreview.click()
      await expect(modal.getByRole('heading', { name: 'Проверьте изменения' })).toBeFocused()
      await confirm(page)

      await expect(modal.getByRole('heading', { name: 'Прайс импортирован' })).toBeVisible()
      const scopes = modal
        .getByRole('table', { name: 'Услуги в итоге импорта' })
        .getByRole('cell', { name: 'Все точки', exact: true })
      await expect(scopes).toHaveCount(3)
      for (const cell of await scopes.all()) await expect(cell).toBeVisible()
      await expect(footer.getByRole('button')).toHaveCount(1)
      await expect(footer.getByRole('button', { name: 'К услугам' })).toBeVisible()
      await page.screenshot({ path: test.info().outputPath('I16-result.png') })

      const copyLink = modal.getByRole('button', { name: 'Скопировать ссылку на итог' })
      const startNew = modal.getByRole('button', { name: 'Начать новый импорт' })
      await expect(footer.getByRole('button', { name: 'Скопировать ссылку на итог' })).toHaveCount(
        0,
      )
      await expect(footer.getByRole('button', { name: 'Начать новый импорт' })).toHaveCount(0)
      await copyLink.scrollIntoViewIfNeeded()
      await page.screenshot({ path: test.info().outputPath('I16-result-actions.png') })
      await copyLink.focus()
      await page.keyboard.press('Enter')
      await expect(modal.getByRole('button', { name: 'Ссылка скопирована' })).toBeVisible()
      expect(await page.evaluate(() => Reflect.get(window, 'copiedImportResult'))).toBe(
        new URL(`/settings/services?importResult=${operationId}`, page.url()).href,
      )
      await page.keyboard.press('Tab')
      await expect(startNew).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(modal.getByRole('heading', { name: 'Выберите файл с прайсом' })).toBeFocused()
    } finally {
      fixture.dispose()
    }
  })
}
