import { expect, test, type Page, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { TENANT_ID, keepEventStreamOpen, mockOwner } from './fixtures/api'

/**
 * Мастер «Начало работы», шаг 1 «Компания» (US-M02-01) у нового владельца без организации.
 * Backend замокан: ответы повторяют контракт `/auth/me` и `POST /organizations`.
 */

const backAction = (page: Page) =>
  (page.viewportSize()?.width ?? 1440) < 768
    ? page.getByRole('link', { name: 'Назад', exact: true })
    : page.getByRole('button', { name: 'Назад', exact: true })

const USER = {
  id: '01990000-0000-7000-8000-000000000f01',
  email: 'owner@example.test',
  displayName: 'Мария Владелец',
  status: 'ACTIVE',
  emailVerifiedAt: '2026-09-01T09:00:00Z',
  deletionDueAt: null,
  createdAt: '2026-09-01T09:00:00Z',
  updatedAt: '2026-09-01T09:00:00Z',
}
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** Новый владелец: организации нет, право создать есть; после создания членство появляется в `/auth/me`. */
async function mockNewOwner(page: Page): Promise<{ created: () => number }> {
  await mockOwner(page, { tariffRequired: true })
  let created = 0
  await page.route('**/api/v1/auth/me', (route) =>
    json(route, 200, {
      user: USER,
      canCreateOrganization: created === 0,
      memberships:
        created === 0
          ? []
          : [{ tenantId: TENANT_ID, organizationName: 'QA Иванов', role: 'OWNER' }],
    }),
  )
  await page.route('**/api/v1/organizations', async (route) => {
    created += 1
    await new Promise((resolve) => setTimeout(resolve, 200))
    return json(route, 201, {
      id: TENANT_ID,
      name: 'QA Иванов',
      defaultTimezone: 'Europe/Moscow',
      defaultCurrency: 'RUB',
      status: 'ACTIVE',
      createdAt: '2026-10-28T09:00:00Z',
      updatedAt: '2026-10-28T09:00:00Z',
    })
  })
  return { created: () => created }
}

test.describe('прямое открытие шага до проверки сессии', () => {})

test.describe('шаг 1 «Компания» (US-M02-01)', () => {
  test('экран по макету: прогресс, поля, подсказки; пустое название не отправляется', async ({
    page,
  }) => {
    const state = await mockNewOwner(page)
    await page.goto('/onboarding/company')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Расскажите о компании' }),
    ).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Шаги начала работы' })).toContainText(
      'Шаг 1 из 5',
    )
    await expect(page.getByRole('textbox', { name: 'Название компании' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Часовой пояс', exact: true })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Основная валюта', exact: true })).toBeVisible()
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(axe.violations).toEqual([])

    await page.getByRole('button', { name: 'Создать компанию и выбрать тариф' }).click()
    await expect(page.getByText('Введите название компании.')).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Название компании' })).toBeFocused()
    expect(state.created()).toBe(0)
  })

  test('название из 201 символа, набранное с клавиатуры, не обрезается: «Слишком длинное название»', async ({
    page,
  }) => {
    const state = await mockNewOwner(page)
    await page.goto('/onboarding/company')
    const name = page.getByRole('textbox', { name: 'Название компании' })
    await name.pressSequentially('я'.repeat(201))
    await page.getByRole('button', { name: 'Создать компанию и выбрать тариф' }).click()
    await expect(page.getByText('Слишком длинное название')).toBeVisible()
    expect(state.created()).toBe(0)
  })

  test('создание: «Создаём компанию…», одна организация при двойном нажатии, переход к шагу 2 с галочкой у шага 1', async ({
    page,
  }) => {
    const state = await mockNewOwner(page)
    await page.goto('/onboarding/company')
    await page.getByRole('textbox', { name: 'Название компании' }).fill('QA Иванов')
    const button = page.getByRole('button', { name: 'Создать компанию и выбрать тариф' })
    await button.dblclick()
    await expect(page.getByText('Создаём компанию…')).toBeVisible()
    await expect(page).toHaveURL(/\/onboarding\/plan$/)
    expect(state.created()).toBe(1)
    await page.getByRole('radio', { name: 'Start', exact: true }).check()
    const selected = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/v1/organization/tariff',
    )
    await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).click()
    const command = await selected
    expect(command.headers()['idempotency-key']).toBeTruthy()
    expect(command.postDataJSON()).toEqual({
      tariffId: 'START',
      termsVersion: '2026-11-18.r8',
      expectedRevision: 0,
    })
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    expect(state.created()).toBe(1)
    // V2: компания создана один раз, тариф подтверждается отдельной серверной командой.
    // В ряду шагов шаг «Компания» выполнен.
    const steps = page.getByRole('navigation', { name: 'Шаги начала работы' })
    const disclosure = steps.getByRole('button', { name: 'Все шаги', exact: true })
    if ((page.viewportSize()?.width ?? 1280) < 768) await disclosure.click()
    await expect(steps.getByRole('listitem').first()).toContainText('выполнено')
    if ((page.viewportSize()?.width ?? 1280) < 768) await disclosure.click()
  })
})

test.describe('шаг 3 «Точка и график» (US-M02-04)', () => {
  test('восстановление default, создание POST → PUT, черновики по точкам, ошибка другой точки, переход к услугам', async ({
    page,
  }) => {
    // Сценарий раскладки desktop (карточки точек) — и в проекте mobile.
    await page.setViewportSize({ width: 1440, height: 1000 })
    await mockOwner(page)
    // Конечный SSE-мок переподключается и может обновить квоту прямо во время клика.
    await keepEventStreamOpen(page)
    const writes: string[] = []
    page.on('request', (request) => {
      if (
        ['POST', 'PUT', 'PATCH'].includes(request.method()) &&
        request.url().includes('/locations')
      )
        writes.push(`${request.method()} ${new URL(request.url()).pathname}`)
    })
    await page.goto('/onboarding/location')
    await expect(page.getByRole('heading', { level: 1, name: 'Точка и график' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Шаги начала работы' })).toContainText(
      'Шаг 3 из 5',
    )
    // У точки без серверной недели — стандартный черновик 10:00–19:00 и повтор только PUT.
    await expect(
      page.getByTestId('location-card').filter({ hasText: 'Студия на Тверской' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('input[name="opens-1"]')).toHaveValue('10:00')
    await expect(page.getByText('График точки ещё не сохранён')).toBeVisible()
    const next = page.getByTestId('location-continue')
    await expect(next).toBeDisabled()
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(axe.violations).toEqual([])
    await page.getByRole('button', { name: 'Сохранить график' }).click()
    await expect(next).toBeEnabled()

    // Плюс → «Добавить точку» → одна новая точка, выбрана, неделя сохранена.
    await page.getByRole('button', { name: 'Добавить точку', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Добавить точку', exact: true })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel('Название точки').fill('Студия на Арбате')
    await dialog.getByRole('button', { name: 'Добавить точку' }).dblclick()
    await expect(dialog).toBeHidden()
    await expect(
      page.getByTestId('location-card').filter({ hasText: 'Студия на Арбате' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('location-card')).toHaveCount(2)
    await expect(next).toBeEnabled()
    expect(writes.filter((item) => item === 'POST /api/v1/locations')).toHaveLength(1)

    // Неверный интервал второй точки: переключение разрешено, ошибка остаётся у неё.
    await page.locator('input[name="opens-1"]').fill('20:00')
    await page.locator('input[name="closes-1"]').fill('09:00')
    await expect(page.getByText('Время окончания должно быть позже времени начала.')).toBeVisible()
    await expect(page.locator('input[name="opens-1"]')).toHaveAttribute('aria-invalid', 'true')
    const cards = page.getByTestId('location-card')
    await cards.filter({ hasText: 'Студия на Тверской' }).click()
    await expect(page.locator('input[name="opens-1"]')).toHaveValue('10:00')
    await expect(cards.filter({ hasText: 'Студия на Арбате' })).toContainText(
      'График заполнен неверно',
    )
    await expect(page.locator('#location-step-hint')).toHaveText(
      'Исправьте график: Студия на Арбате.',
    )
    await expect(next).toBeDisabled()
    // Клавиатура: выбор карточки Enter.
    await cards.filter({ hasText: 'Студия на Арбате' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('input[name="opens-1"]')).toHaveValue('20:00')
    await page.locator('input[name="opens-1"]').fill('08:00')
    await expect(next).toBeEnabled()

    await next.click()
    await expect(page).toHaveURL(/\/onboarding\/services$/)
    // POST один, PUT — инициализации и одна изменённая неделя; подтверждённые не повторяются.
    expect(writes.filter((item) => item.startsWith('POST'))).toHaveLength(1)
    expect(writes.filter((item) => item.startsWith('PUT'))).toHaveLength(3)
  })

  test('Codex-R2 п.3 / AC-04: пустое название — ошибка по клику и по Enter без POST, затем точка создаётся', async ({
    page,
  }) => {
    await mockOwner(page)
    await keepEventStreamOpen(page)
    const posts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/locations')
        posts.push(request.url())
    })
    await page.goto('/onboarding/location')
    await page.getByRole('button', { name: 'Добавить точку', exact: true }).click()
    const create = page.getByRole('dialog', { name: 'Добавить точку', exact: true })
    await expect(create).toBeVisible()
    const submit = create.getByRole('button', { name: 'Добавить точку' })
    const name = create.getByLabel('Название точки')
    // Кнопка доступна и до ввода не выглядит недоступной (не серая и не прозрачная).
    await expect(submit).toBeEnabled()
    const look = await submit.evaluate((element) => {
      const style = getComputedStyle(element)
      return { opacity: style.opacity, cursor: style.cursor }
    })
    expect(look).toEqual({ opacity: '1', cursor: expect.not.stringMatching('not-allowed') })

    await submit.click()
    await expect(create.getByText('Введите название точки.')).toBeVisible()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await name.focus()
    await page.keyboard.press('Enter')
    await expect(create.getByText('Введите название точки.')).toBeVisible()
    await expect(submit).toBeEnabled()
    expect(posts).toHaveLength(0)

    await name.fill('Студия на Арбате')
    await page.keyboard.press('Enter')
    await expect(create).toBeHidden()
    await expect(
      page.getByTestId('location-card').filter({ hasText: 'Студия на Арбате' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(posts).toHaveLength(1)
  })

  test('D2 сравнение: отмена возвращает ту же точку; Компания доступна через progress; окно возвращает на шаг', async ({
    page,
  }) => {
    await mockOwner(page)
    // Arrange an actual assigned tariff through the UI before testing an ordinary comparison.
    await page.goto('/onboarding/plan')
    await page.getByRole('radio', { name: 'Growth', exact: true }).check()
    await page.getByRole('button', { name: 'Подтвердить Growth', exact: true }).click()
    await page.getByRole('button', { name: 'К точке и графику', exact: true }).click()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    const writes: string[] = []
    page.on('request', (request) => {
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())) writes.push(request.url())
    })
    await page.goto('/onboarding/location')
    await page.getByRole('button', { name: 'Изменить точку «Студия на Тверской»' }).click()
    const dialog = page.getByRole('dialog', { name: 'Изменить точку' })
    await expect(dialog.getByRole('switch', { name: 'Точка активна', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Отмена' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    await backAction(page).click()
    await expect(page).toHaveURL(/\/onboarding\/plan\?from=locations$/)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Сравнить тарифы', exact: true }),
    ).toBeVisible()
    await page.getByRole('radio', { name: 'Growth', exact: true }).check()
    const cancelComparison =
      (page.viewportSize()?.width ?? 1440) < 768
        ? page.getByRole('link', { name: 'Назад', exact: true })
        : page.getByRole('button', { name: 'Отмена', exact: true })
    await cancelComparison.click()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    await expect(
      page.getByTestId('location-card').filter({ hasText: 'Студия на Тверской' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await backAction(page).click()
    await expect(page).toHaveURL(/\/onboarding\/plan\?from=locations$/)
    const progress = page.getByRole('navigation', { name: 'Шаги начала работы' })
    if ((page.viewportSize()?.width ?? 1440) < 768)
      await progress.getByRole('button', { name: 'Все шаги', exact: true }).click()
    await progress.getByRole('button', { name: /^Компания(?:\s|$)/ }).click()
    await expect(page).toHaveURL(/\/onboarding\/company$/)
    expect(writes).toEqual([])
  })
})

test('импорт прайса · шаг 04 сохраняет ручной ввод при закрытии', async ({ page, browserName }) => {
  await page.setViewportSize(
    browserName === 'chromium' ? { width: 1440, height: 1100 } : { width: 390, height: 844 },
  )
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.abort(),
  )
  await mockOwner(page, { emptyServiceCatalog: true })
  await page.route('**/api/v1/services/imports/previews', (route) =>
    json(route, 422, {
      error: { code: 'IMPORT_FILE_UNREADABLE', message: 'Fixture', traceId: 'preview-fixture' },
    }),
  )
  await page.goto('/onboarding/services')
  const trigger = page.getByRole('button', { name: 'Загрузить прайс', exact: true })
  const manualName = page.getByRole('textbox', { name: 'Название услуги' })
  const proceed = page.getByRole('button', { name: 'Продолжить', exact: true })
  await expect(trigger).toBeVisible()
  await expect(proceed).toBeDisabled()
  await manualName.fill('Ручной черновик')
  await page.screenshot({ path: test.info().outputPath('O01-onboarding.png') })
  await trigger.click()

  const dialog = page.getByRole('dialog', { name: 'Загрузить прайс', exact: true })
  const fileName = 'ДлинноеИмяИсходногоФайла'.repeat(5) + '.csv'
  await dialog.locator('input[type=file]').setInputFiles({
    name: fileName,
    mimeType: 'text/csv',
    buffer: Buffer.from('Название услуги;Цена\nНовая услуга;100'),
  })
  await expect(dialog.getByText(fileName, { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Подтвердить импорт' })).toHaveCount(0)

  const warning = page.getByRole('dialog', { name: 'Закрыть импорт без сохранения?' })
  for (const close of ['Закрыть импорт', 'Назад', 'Escape']) {
    if (close === 'Escape') await page.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: close, exact: true }).click()
    await expect(warning.getByRole('button', { name: 'Остаться', exact: true })).toBeFocused()
    if (close === 'Escape') {
      await page.screenshot({ path: test.info().outputPath('I11-discard.png') })
      await warning.getByRole('button', { name: 'Закрыть без сохранения' }).click()
    } else {
      await warning.getByRole('button', { name: 'Остаться', exact: true }).click()
      await expect(dialog.getByText(fileName, { exact: true })).toBeVisible()
    }
  }
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(manualName).toHaveValue('Ручной черновик')
  await expect(proceed).toBeDisabled()
  await expect(page).toHaveURL(/\/onboarding\/services$/)
  await trigger.click()
  await expect(dialog.getByText('Файл не выбран')).toBeVisible()
})
