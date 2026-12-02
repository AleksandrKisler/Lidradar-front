import { expect, test, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  CONVERSATION_ID,
  mockGuest,
  mockOwner,
  OPPORTUNITY_ID,
  RISK_ID,
  TENANT_ID,
  INVITATION_CODE,
  USED_INVITATION_CODE,
  ADMIN_IDS,
  failNextAdminCommand,
  setOpportunityStage,
  keepEventStreamOpen,
} from './fixtures/api'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa']

function loginHeading(page: Page): Locator {
  return page.getByRole('heading', {
    name: (page.viewportSize()?.width ?? 1280) < 768 ? 'Вход в аккаунт' : 'Вход в LidRadar',
    exact: true,
  })
}
function onboardingBack(page: Page): Locator {
  return (page.viewportSize()?.width ?? 1280) < 768
    ? page.getByRole('link', { name: 'Назад', exact: true })
    : page.getByRole('button', { name: 'Назад', exact: true })
}
async function expectSelectedOnboardingLocation(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Точка и график', exact: true })).toBeVisible()
  const selected = page
    .getByRole('group', { name: 'Выбор графика', exact: true })
    .getByTestId('location-card')
    .filter({ hasText: 'Студия на Тверской' })
  await expect(selected).toBeVisible()
  await expect(selected).toHaveAttribute('aria-pressed', 'true')
  await expect(selected).toHaveAttribute(
    'aria-describedby',
    'location-status-01990000-0000-7000-8000-000000000201',
  )
  const isMobile = (page.viewportSize()?.width ?? 1440) < 768
  await expect(
    page.getByRole('heading', {
      name: isMobile ? 'График · Студия на Тверской' : 'График точки «Студия на Тверской»',
      exact: true,
    }),
  ).toBeVisible()
}

/** D4 reason-first: идентичность карточки задаёт ID, а имя не обязано быть heading. */
function riskCards(page: Page): Locator {
  return page.getByRole('list', { name: 'Список активных рисков' }).locator('li[data-risk-id]')
}
function openRisk(page: Page, id = RISK_ID): Locator {
  return page.locator(`[data-risk-id="${id}"]`).getByRole('link', {
    name: 'Разобрать риск: Дмитрий Соколов',
    exact: true,
  })
}
/** Query сравнивается семантически и целиком, включая вложенный путь возврата. */
async function expectWorkspaceURL(
  page: Page,
  pathname: string,
  query: Record<string, string> = {},
): Promise<void> {
  const origin = new URL(
    test.info().project.use.baseURL ?? process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173',
  ).origin
  const entries = Object.entries(query)
  await expect(page).toHaveURL(
    (url) =>
      url.origin === origin &&
      url.pathname === pathname &&
      url.searchParams.size === entries.length &&
      entries.every(([key, value]) => url.searchParams.get(key) === value),
  )
}

async function selectTelegramSource(page: Page): Promise<void> {
  const tab = page
    .getByRole('group', { name: 'Источник сообщений', exact: true })
    .getByRole('button', { name: 'Telegram', exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-pressed', 'true')
}

async function selectStartTariff(page: Page): Promise<void> {
  await page.goto('/onboarding/plan')
  await page.getByRole('radio', { name: 'Start', exact: true }).check()
  await page.getByRole('button', { name: 'Подтвердить Start', exact: true }).click()
  await page.getByRole('button', { name: 'К точке и графику', exact: true }).click()
  await expect(page).toHaveURL(/\/onboarding\/location$/)
}

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(violations).toEqual([])
}

test.describe('гость', () => {
  test.beforeEach(async ({ page }) => mockGuest(page))

  test('защищённый адрес ведёт на вход с путём возврата', async ({ page }) => {
    await page.goto('/radar?severity=HIGH')
    await expect(page).toHaveURL(/\/login\?redirect=\/radar\?severity=HIGH$/)
    await expect(loginHeading(page)).toBeVisible()
    await expectNoAxeViolations(page)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  })

  test('форма входа проверяет поля и не раскрывает причину отказа', async ({ page }) => {
    await page.goto('/login')
    const submit = page.getByRole('button', { name: 'Войти' })
    await submit.click()
    await expect(page.getByText('Введите электронную почту')).toBeVisible()
    await expect(page.getByText('Введите пароль')).toBeVisible()

    await page.getByLabel('Электронная почта').fill('owner@example.test')
    await page.getByLabel('Пароль', { exact: true }).fill('wrong-password-123')
    await submit.click()
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Не удалось войти')
    await expect(alert).toContainText('Проверьте электронную почту и пароль')
    await expect(page.getByLabel('Пароль', { exact: true })).toHaveValue('wrong-password-123')
    await expectNoAxeViolations(page)
  })
})

test.describe('поток сигналов', () => {
  test('сигнал risk.* инвалидирует ленту, запрос идёт с заголовком организации', async ({
    page,
  }) => {
    await mockOwner(page, { events: 'event' })
    const eventRequests: string[] = []
    let risksRequests = 0
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/events')) {
        eventRequests.push(request.headers()['x-tenant-id'] ?? '')
      }
      if (request.url().includes('/api/v1/risks?')) risksRequests += 1
    })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    await expect.poll(() => eventRequests.length).toBeGreaterThan(0)
    expect(eventRequests[0]).toBe(TENANT_ID)
    // Первый запрос ленты — загрузка страницы, второй — перечитывание по сигналу.
    await expect.poll(() => risksRequests, { timeout: 10_000 }).toBeGreaterThanOrEqual(2)
  })

  test('без потока интерфейс работает по REST и предупреждает о ручном обновлении', async ({
    page,
  }) => {
    await mockOwner(page, { events: 'unavailable' })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    await expect(page.getByText('47 000 ₽')).toBeVisible()
    // Состояние потока — в доступном имени кнопки обновления и красной точке (Figma 256:2511).
    await expect(
      page.getByRole('button', { name: /Обновить Radar.*Автообновление недоступно/ }),
    ).toBeVisible()
    await expect(
      page.getByRole('status').filter({ hasText: 'Автообновление недоступно' }),
    ).toHaveCount(1)
    await expectNoAxeViolations(page)
  })
})

test.describe('владелец организации', () => {
  test.beforeEach(async ({ page }) => mockOwner(page))

  test('Radar показывает сводку, ленту и фильтр в адресе', async ({ page }) => {
    const risksRequests: string[] = []
    const tenantHeaders: string[] = []
    page.on('request', (request) => {
      if (!request.url().includes('/api/v1/')) return
      if (request.url().includes('/api/v1/risks')) risksRequests.push(request.url())
      const header = request.headers()['x-tenant-id']
      if (header) tenantHeaders.push(header)
    })

    await page.goto('/')
    await expect(page).toHaveURL(/\/radar$/)
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    // Название организации видно в контексте страницы при любой ширине (дизайн v2).
    await expect(page.getByText('Студия «Блик»').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('47 000 ₽')).toBeVisible()
    await expect(page.getByText('12 000 ₽')).toBeVisible()
    await expect(riskCards(page)).toHaveCount(2)
    expect(
      await riskCards(page).evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-risk-id')),
      ),
    ).toEqual([RISK_ID, '01990000-0000-7000-8000-000000000302'])
    await expectNoAxeViolations(page)

    // D4: inline фильтры доступны на всех адаптивах.
    await page.getByRole('combobox', { name: 'Важность', exact: true }).selectOption('CRITICAL')
    await expect(page).toHaveURL(/severity=CRITICAL/)
    await expect(riskCards(page)).toHaveCount(1)
    await expect(page.locator(`[data-risk-id="${RISK_ID}"]`)).toBeVisible()

    // Представление ленты переключается без перезагрузки: список и плитки показывают ту же карточку.
    // На телефоне переключателя нет (Figma 630:7247), лента остаётся в сохранённом виде.
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      await page.getByRole('button', { name: 'Список' }).click()
      await expect(page.getByRole('button', { name: 'Список' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect(riskCards(page)).toHaveCount(1)
      await expect(page.locator(`[data-risk-id="${RISK_ID}"]`)).toBeVisible()
      await page.getByRole('button', { name: 'Плитки' }).click()
    } else {
      await expect(page.getByRole('group', { name: 'Представление' })).toHaveCount(0)
    }
    await expect(page.getByRole('link', { name: /Разобрать риск: Дмитрий Соколов/ })).toBeVisible()
    expect(
      risksRequests.some((url) => url.includes('severity=CRITICAL') && url.includes('active=true')),
    ).toBe(true)

    // Каждый tenant-scoped запрос несёт заголовок выбранной организации.
    expect(tenantHeaders.length).toBeGreaterThan(0)
    expect(new Set(tenantHeaders)).toEqual(new Set([TENANT_ID]))
  })

  test('вкладки статуса фильтруют ленту без чисел и сохраняются в адресе', async ({ page }) => {
    const feedRequests: string[] = []
    const summaryRequests: string[] = []
    page.on('request', (request) => {
      const url = request.url()
      if (/\/api\/v1\/risks\?/.test(url)) feedRequests.push(url)
      if (url.includes('/api/v1/radar')) summaryRequests.push(url)
    })
    // Источник подключён: пустая вкладка говорит о вкладке, а не о подключении.
    await page.route('**/api/v1/organization/onboarding', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          complete: true,
          nextStep: null,
          steps: [{ key: 'CHANNEL', required: true, done: true }],
          facts: {
            activeLocations: 1,
            locationsWithSchedule: 1,
            activeServices: 1,
            connections: 1,
            liveConnections: 1,
            telegramLinked: false,
          },
          computedAt: '2026-10-23T12:00:00Z',
        }),
      }),
    )
    await page.goto('/radar')
    const group = page.getByRole('group', { name: 'Статус рисков' }).filter({ visible: true })
    await expect(group.getByRole('button', { name: 'Все риски' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Чисел у вкладок нет: сводка не отдаёт разбивку по статусам.
    await expect(group).not.toContainText(/\d/)
    await expect(riskCards(page)).toHaveCount(2)
    expect(
      await riskCards(page).evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-risk-id')),
      ),
    ).toEqual([RISK_ID, '01990000-0000-7000-8000-000000000302'])
    expect(feedRequests.at(-1)).toContain('active=true')
    expect(feedRequests.at(-1)).not.toContain('status=')

    const openCount = page
      .getByRole('region', { name: 'Сводка', exact: true })
      .getByRole('listitem')
      .first()
      .locator('p:nth-child(2)')
    await expect(openCount).toHaveText('2')
    await group.getByRole('button', { name: 'Новые' }).click()
    await expect(page).toHaveURL(/status=OPEN/)
    // Число из сводки относится ко всем активным рискам: на вкладке в заголовке его нет.
    await expect(
      page.getByRole('heading', { name: 'Активные риски', exact: true, includeHidden: true }),
    ).not.toContainText('·')
    await expect(openCount).toHaveText('2')
    await expect(page.getByText('Это все риски этой вкладки по выбранным фильтрам.')).toBeVisible()
    await expect(group.getByRole('button', { name: 'Новые' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect.poll(() => feedRequests.at(-1)).toContain('status=OPEN')
    expect(feedRequests.at(-1)).not.toContain('active=')

    await group.getByRole('button', { name: 'В работе' }).click()
    await expect(page).toHaveURL(/status=ACKNOWLEDGED/)
    await expect
      .poll(() => feedRequests.at(-1))
      .toMatch(/status=ACKNOWLEDGED&status=ACTED|status=ACTED&status=ACKNOWLEDGED/)
    expect(feedRequests.at(-1)).not.toContain('active=')
    await expect(page.getByText('Нет рисков в работе')).toBeVisible()
    await expect(page.getByText('Сейчас всё под контролем')).toHaveCount(0)

    // Перезагрузка сохраняет вкладку, фильтры её не сбрасывают.
    await page.reload()
    await expect(
      page
        .getByRole('group', { name: 'Статус рисков' })
        .filter({ visible: true })
        .getByRole('button', { name: 'В работе' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('combobox', { name: 'Важность', exact: true }).selectOption('CRITICAL')
    await expect(page).toHaveURL(/status=ACKNOWLEDGED/)
    await expect(page).toHaveURL(/severity=CRITICAL/)

    // Сводка статус не получает.
    expect(summaryRequests.every((url) => !url.includes('status='))).toBe(true)

    // Возврат на «Все риски» убирает параметр и снова запрашивает active=true.
    await page
      .getByRole('group', { name: 'Статус рисков' })
      .filter({ visible: true })
      .getByRole('button', { name: 'Все риски' })
      .click()
    await expect(page).not.toHaveURL(/status=/)
    await expect.poll(() => feedRequests.at(-1)).toContain('active=true')
  })

  test('карточка риска: контекст, команды и история', async ({ page }) => {
    await page.goto('/radar?severity=CRITICAL')
    await openRisk(page).click()
    await expectWorkspaceURL(page, `/risks/${RISK_ID}`, { returnTo: '/radar?severity=CRITICAL' })
    // Дизайн v2: заголовок — тип риска, клиент — в подзаголовке.
    await expect(page.getByRole('heading', { level: 1, name: 'Нет ответа клиенту' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Почему это риск' })).toBeVisible()
    await expect(
      page.getByText('Бизнес не ответил клиенту в течение 60 рабочих минут').first(),
    ).toBeVisible()
    await expect(page.getByText('Действий пока нет.')).toBeVisible()
    await expectNoAxeViolations(page)

    // Команды: взять в работу, получить рекомендацию, записать действие и исход.
    await page.getByRole('button', { name: 'Взять в работу' }).click()
    await expect(page.getByRole('button', { name: 'Взять в работу' })).toHaveCount(0)
    await expect(page.getByText('В работе', { exact: true }).first()).toBeVisible()

    await page.getByRole('button', { name: 'Получить рекомендацию' }).click()
    await expect(page.getByText('Ответьте клиенту и назовите цену.')).toBeVisible()

    await page.getByLabel('Что вы сделали').selectOption('CALL')
    await page.getByLabel('Заметка').first().fill('Договорились созвониться вечером')
    await page.getByRole('button', { name: 'Записать действие' }).click()
    await expect(page.getByText('Действие записано.')).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'История' }).getByText('Звонок клиенту'),
    ).toBeVisible()

    await page.getByLabel('Чем ответил клиент').selectOption('THINKING')
    await page.getByRole('button', { name: 'Записать исход' }).click()
    await expect(page.getByText('Исход записан.')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Последний исход сделки' })).toContainText(
      'Думает',
    )
    await expect(page.getByRole('list', { name: 'История' }).getByText('Думает')).toHaveCount(0)
    await expectNoAxeViolations(page)

    // Возврат в Radar сохраняет фильтры, с которыми открыли карточку.
    await page.getByRole('main').getByRole('link', { name: 'К рискам', exact: true }).click()
    await expect(page).toHaveURL(/\/radar\?severity=CRITICAL$/)
  })

  test('«В работе»: после записи действия карточка остаётся в группе, reload и back её сохраняют', async ({
    page,
  }) => {
    await page.goto(`/risks/${RISK_ID}`)
    await page.getByLabel('Что вы сделали').selectOption('CALL')
    await page.getByRole('button', { name: 'Записать действие' }).click()
    await expect(page.getByText('Действие записано.')).toBeVisible()

    await page.goto('/radar?status=ACKNOWLEDGED')
    const card = openRisk(page)
    await expect(card).toBeVisible()
    await page.reload()
    await expect(openRisk(page)).toBeVisible()

    await openRisk(page).click()
    await expectWorkspaceURL(page, `/risks/${RISK_ID}`, { returnTo: '/radar?status=ACKNOWLEDGED' })
    await page.goBack()
    await expectWorkspaceURL(page, '/radar', { status: 'ACKNOWLEDGED' })
    await expect(openRisk(page)).toBeVisible()
  })

  test('подтверждение оплаты: возвращённая выручка, конфликт при повторе и отдельная обычная оплата', async ({
    page,
  }) => {
    await page.goto(`/risks/${RISK_ID}`)
    // Доказательная цепочка: действие и исход «Оплатил».
    await page.getByLabel('Что вы сделали').selectOption('CALL')
    await page.getByRole('button', { name: 'Записать действие' }).click()
    await expect(page.getByText('Действие записано.')).toBeVisible()
    await page.getByLabel('Чем ответил клиент').selectOption('PAID')
    await page.getByRole('button', { name: 'Записать исход' }).click()
    await expect(page.getByText('Исход записан.')).toBeVisible()

    await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
    const dialog = page.getByRole('dialog', {
      name: /^(Подтвердить оплату|Подтверждение оплаты|Сверка оплаты)$/,
    })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Сумма оплаты')).toHaveValue('31000.00')
    await expect(dialog.locator('input[name="attributionType"]:checked')).toHaveCount(0)
    await dialog.getByRole('radio', { name: /Возвращённая выручка/ }).check()
    await expect(dialog.getByRole('radio', { name: /Возвращённая выручка/ })).toBeChecked()
    await expect(dialog.getByText('риск → звонок клиенту → исход «Оплатил»')).toBeVisible()
    await expectNoAxeViolations(page)

    await dialog.getByLabel('Я подтверждаю, что оплата получена').check()
    await dialog.getByRole('button', { name: 'Подтвердить 31 000 ₽' }).click()
    await expect(dialog.getByText('Оплата подтверждена')).toBeVisible()
    await expect(dialog.getByText('31 000 ₽ · Возвращённая выручка')).toBeVisible()
    await dialog.getByRole('button', { name: 'Готово' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('region', { name: 'Потенциал сделки' })).toContainText('31 000 ₽')

    // Вторая оплата по возвращённой выручке: сервер отвечает 409. Повторить тот же платёж
    // нельзя: интерфейс просит сверить историю оплат и ничего не записывает.
    await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
    await dialog.getByLabel('Сумма оплаты').fill('5 000')
    await dialog.getByRole('radio', { name: /Возвращённая выручка/ }).check()
    await dialog.getByLabel('Я подтверждаю, что оплата получена').check()
    await dialog.getByRole('button', { name: 'Подтвердить 5 000 ₽' }).click()
    const conflict = dialog.getByRole('alert')
    await expect(conflict).toContainText('По сделке уже есть возвращённая выручка')
    await expect(dialog.getByRole('heading', { name: 'Сверка оплаты' })).toBeVisible()
    if ((page.viewportSize()?.width ?? 1440) < 768) {
      await expect(conflict).toContainText('В меню откройте «Аналитика» → «Оплаты»')
    } else {
      await expect(dialog.getByRole('link', { name: 'К оплатам' })).toBeVisible()
    }
    await expect(dialog.getByRole('radio', { name: /Возвращённая выручка/ })).toHaveCount(0)
    await expect(
      dialog.getByRole('button', { name: 'Подтвердить как обычную оплату' }),
    ).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Подтвердить 5 000 ₽' })).toHaveCount(0)
    await expectNoAxeViolations(page)
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).last().click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('region', { name: 'Потенциал сделки' })).toContainText('31 000 ₽')

    // Отдельный дополнительный платёж подтверждается в новой форме и по явному выбору связи.
    await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
    await expect(dialog).toContainText('5 000 ₽ · Возвращённая выручка')
    await dialog.getByRole('button', { name: 'Указать результат сверки' }).click()
    await dialog.getByRole('button', { name: 'Оплата получена и ещё не учтена' }).click()
    await dialog.getByLabel('Сумма оплаты').fill('5 000')
    await dialog.getByRole('radio', { name: /Оплата без связи с риском/ }).check()
    await dialog.getByLabel('Я подтверждаю, что оплата получена').check()
    await dialog.getByRole('button', { name: 'Подтвердить 5 000 ₽' }).click()
    await expect(dialog.getByText('Оплата подтверждена')).toBeVisible()
    await expect(dialog.getByText('5 000 ₽ · Оплата без связи с риском')).toBeVisible()
    await dialog.getByRole('button', { name: 'Готово' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('region', { name: 'Потенциал сделки' })).toContainText('31 000 ₽')
  })

  test('оценка сигнала: подтверждение, затем ложное срабатывание с каскадом', async ({
    page,
  }, testInfo) => {
    let writes = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/feedback')) writes++
    })
    await page.goto('/radar')
    await openRisk(page).click()
    const panel = page.getByRole('region', { name: 'Оценка сигнала' })
    await panel.getByRole('radio', { name: /Риск подтвердился/ }).check()
    await panel.getByRole('button', { name: 'Записать оценку' }).click()
    await expect(panel.getByText('Оценка записана')).toBeVisible()
    await expect(
      panel.getByText('согласие на использование данных для обучения не действовало'),
    ).toBeVisible()

    await page.reload()
    await expect(panel.getByText('Оценка записана')).toBeVisible()
    await expect(panel.getByRole('radio')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Оценить ещё раз' }).click()
    await panel.getByRole('radio', { name: /Ложное срабатывание/ }).check()
    await panel.getByLabel('Почему сигнал ложный').selectOption('NOT_A_LEAD')
    await expect(panel.getByText('закрыта как потерянная')).toBeVisible()
    await expectNoAxeViolations(page)
    await panel.getByRole('button', { name: 'Записать и закрыть риск' }).click()
    const dialog = page.getByRole('dialog', { name: 'Закрыть риск как ложное срабатывание?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Закрыть риск' }).click()
    await expect(dialog).toBeHidden()
    await expect(panel.getByText('Ложное срабатывание · Это не клиент')).toBeVisible()
    await expect(page.getByText('Риск закрыт. Новые действия по риску недоступны.')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Этап сделки' })).toContainText('Потеряна')

    await page.goBack()
    await page.goto(`/risks/${RISK_ID}`)
    await expect(panel.getByText('Ложное срабатывание · Это не клиент')).toBeVisible()
    await page.reload()
    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 834, height: 1194 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport)
      await expect(panel.getByText('Ложное срабатывание · Это не клиент')).toBeVisible()
      await expect(
        panel.getByText('согласие на использование данных для обучения не действовало'),
      ).toBeVisible()
      await expect(panel.locator('#risk-feedback-title')).toHaveClass('sr-only')
      await expect(panel.getByRole('radio')).toHaveCount(0)
      await expect(panel.getByRole('button', { name: 'Оценить ещё раз' })).toHaveCount(0)
      await expect(page.getByRole('region', { name: 'История' })).toBeVisible()
      await panel.screenshot({ path: testInfo.outputPath(`own-feedback-${viewport.width}.png`) })
    }
    expect(writes).toBe(2)
  })

  test('диалоги: поиск, фильтр по риску, переписка и более ранние сообщения', async ({ page }) => {
    await page.goto('/conversations')
    await expect(page.getByRole('heading', { name: 'Диалоги' })).toBeVisible()
    const list = page.getByRole('list', { name: 'Список диалогов' })
    await expect(list.getByRole('link')).toHaveCount(3)
    await expect(list.getByText('Без имени')).toBeVisible()
    await expect(list.getByText('Голосовое сообщение')).toBeVisible()
    await expectNoAxeViolations(page)

    await page.getByRole('button', { name: 'С риском' }).click()
    await expect(page).toHaveURL(/withRisk=true/)
    await expect(list.getByRole('link')).toHaveCount(1)
    await page.getByRole('button', { name: 'Все диалоги' }).click()
    await page
      .getByRole('searchbox', { name: 'Поиск диалогов по имени, телефону или почте', exact: true })
      .fill('елена')
    await expect(page).toHaveURL(/search=%D0%B5%D0%BB%D0%B5%D0%BD%D0%B0|search=елена/)
    await expect(list.getByRole('link')).toHaveCount(1)
    await expect(list.getByText('Елена Волкова')).toBeVisible()
    await page
      .getByRole('button', { name: 'Сбросить фильтры' })
      .isVisible()
      .catch(() => false)
    await page
      .getByRole('searchbox', { name: 'Поиск диалогов по имени, телефону или почте', exact: true })
      .fill('')
    await expect(list.getByRole('link')).toHaveCount(3)

    await list.getByRole('link', { name: /Дмитрий Соколов/ }).click()
    await expect(page).toHaveURL(new RegExp(`/conversations/${CONVERSATION_ID}$`))
    const thread = page.getByRole('region', { name: 'Сообщения' })
    await expect(page.getByRole('heading', { name: 'Дмитрий Соколов' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Открыть в Telegram' })).toHaveAttribute(
      'href',
      'tg://user?id=123',
    )
    const bubbles = thread.locator('li[aria-label]')
    await expect(bubbles).toHaveCount(3)
    await expect(thread.getByText('А на какое время можно завтра?')).toBeVisible()
    await expect(thread.getByText('Вложение недоступно в LidRadar')).toBeVisible()
    await expect(thread.getByText('18 сентября')).toBeVisible()
    await expectNoAxeViolations(page)

    // Ранняя страница ждётся по ответу с курсором: под нагрузкой ответ приходит позже.
    const earlierPage = page.waitForResponse(
      (response) => /\/messages\?.*cursor=/.test(response.url()) && response.ok(),
    )
    await thread.getByRole('button', { name: 'Показать более ранние' }).click()
    await earlierPage
    await expect(thread.getByText('Сообщение удалено в мессенджере.')).toBeVisible()
    await expect(thread.getByText('Удалённый текст')).toHaveCount(0)
    await expect(thread.getByText('Начало переписки')).toBeVisible()
    await expect(thread.getByText('17 сентября')).toBeVisible()
    await expect(bubbles).toHaveCount(4)

    // На телефоне список и переписка — отдельные состояния с возвратом.
    const back = page.getByRole('link', { name: 'К списку', exact: true })
    if ((page.viewportSize()?.width ?? 1280) < 768) {
      await expect(back).toBeVisible()
      await back.click()
      await expect(page).toHaveURL(/\/conversations$/)
      await expect(list.getByRole('link')).toHaveCount(3)
    }
  })

  test('онбординг возобновляется с шага, который назвал сервер', async ({ page }) => {
    await page.goto('/onboarding')
    // У организации есть точка, но нет графика на всю неделю и есть услуга: сервер ведёт к источнику.
    await expect(page).toHaveURL(/\/onboarding\/channel$/)
    await expect(page.getByRole('heading', { name: 'Источник сообщений' })).toBeVisible()
    // Ряд шагов показывает «Шаг 5 из 5»: пройденные шаги отмечены, текущий — «Источник сообщений».
    await expect(page.getByRole('navigation', { name: 'Шаги начала работы' })).toContainText(
      'Шаг 5 из 5',
    )
    // Обязательное подключение — главное действие страницы, а не ссылка в плашке.
    await expect(page.getByRole('button', { name: 'Подключить', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Перейти к подключению' })).toHaveCount(0)
    // Шаги слева видны на широком экране; на телефоне колонка скрыта, содержимое остаётся.
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      const steps = page.getByRole('navigation', { name: 'Шаги начала работы' })
      await expect(steps).toBeVisible()
      // Показаны пять обязательных шагов; необязательной привязки уведомлений в ряду нет.
      await expect(steps.getByRole('listitem')).toHaveCount(5)
      await expect(steps).not.toContainText('Уведомления в Telegram')
    }
    await expectNoAxeViolations(page)
    await onboardingBack(page).click()
    await expect(page).toHaveURL(/\/onboarding\/services$/)
    await expect(page.getByRole('list', { name: 'Добавленные услуги' })).toContainText(
      'Полировка кузова',
    )
    await onboardingBack(page).click()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    // US-M02-04: у точки без серверной недели — стандартный черновик и отдельное сохранение только PUT.
    await expectSelectedOnboardingLocation(page)
    await expect(page.getByText('График точки ещё не сохранён')).toBeVisible()
    const next = page.getByRole('button', { name: 'Сохранить и продолжить' })
    await expect(next).toBeDisabled()
    await expectNoAxeViolations(page)
    const putHours = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().includes('/business-hours'),
    )
    await page.getByRole('button', { name: 'Сохранить график' }).click()
    expect(((await putHours).postDataJSON() as { days: unknown[] }).days).toHaveLength(7)
    await expect(page.getByText('График точки ещё не сохранён')).toHaveCount(0)
    await expect(next).toBeEnabled()
    await next.click()
    await expect(page).toHaveURL(/\/onboarding\/services$/)
  })

  test('онбординг: источник подключается на шаге, а выход без него подписан честно', async ({
    page,
  }) => {
    await selectStartTariff(page)
    await page.goto('/onboarding/channel')
    await expect(
      page.getByRole('heading', { name: 'Источник сообщений', exact: true }),
    ).toBeVisible()
    await selectTelegramSource(page)
    const connect = page.getByRole('button', { name: 'Подключить', exact: true })
    await expect(connect).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Уведомления в Telegram', exact: true }),
    ).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Перейти в Radar', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Подключу позже', exact: true })).toBeVisible()
    await expect(page.getByText('Подключено', { exact: true })).toHaveCount(0)
    await expectNoAxeViolations(page)

    const location = page.getByRole('combobox', { name: 'Точка', exact: true })
    await expect(location.locator('option:checked')).toHaveText('Студия на Тверской')
    const locationId = await location.inputValue()
    const name = page.getByLabel('Название подключения', { exact: true })
    await name.fill('Telegram · переписка клиентов')
    if ((page.viewportSize()?.width ?? 1280) < 768)
      await page.locator('summary').filter({ hasText: 'Что настроить в Telegram' }).click()
    const instruction = page.getByRole('button', {
      name: 'Подробная инструкция со скриншотами',
      exact: true,
    })
    await instruction.click()
    const guide = page.getByRole('dialog', { name: 'Подключение бота' })
    await expect(guide.getByRole('heading', { name: /Откройте Telegram/ })).toBeVisible()
    await expect(
      guide.getByRole('heading', { name: 'Шаг 2. Найдите BotFather', exact: true }),
    ).toBeVisible()
    await expectNoAxeViolations(page)
    await guide.getByRole('button', { name: 'Вернуться к подключению' }).click()
    await expect(guide).toHaveCount(0)
    await expect(instruction).toBeFocused()
    await expect(name).toHaveValue('Telegram · переписка клиентов')
    await page
      .getByLabel('Токен бота', { exact: true })
      .fill('123456789:AAHf1234567890abcdefghijklmnop')
    const command = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/v1/integrations/CONNECTED_BUSINESS_BOT/connect',
    )
    await connect.click()
    expect((await command).postDataJSON()).toMatchObject({
      name: 'Telegram · переписка клиентов',
      locationId,
    })
    const connectedHeading = page.getByRole('heading', {
      name: 'Telegram · переписка клиентов',
      exact: true,
    })
    await expect(connectedHeading).toBeVisible()
    await expect(connectedHeading).toBeFocused()
    await expect(page.getByText('Точка «Студия на Тверской»', { exact: true })).toBeVisible()
    await expect(page.getByText('Подключено', { exact: true })).toBeVisible()
    await expect(page.locator('.source-quota')).toContainText('1 из 2')
    await expect(page.getByRole('button', { name: 'Перейти в Radar', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Подключу позже', exact: true })).toHaveCount(0)
    await expectNoAxeViolations(page)
    await page.getByRole('button', { name: 'Перейти в Radar', exact: true }).click()
    await expect(page).toHaveURL(/\/radar$/)
  })

  test('«Подключу позже» → Radar с баннером → «Продолжить настройку» ведёт обратно на шаг 5', async ({
    page,
  }) => {
    await page.route('**/api/v1/risks**', (route) =>
      route.fulfill({ json: { items: [], nextCursor: null } }),
    )
    await page.goto('/onboarding/channel')
    await page.getByRole('button', { name: 'Подключу позже' }).click()
    await expect(page).toHaveURL(/\/radar$/)
    const banner = page.getByRole('status').filter({ hasText: 'Настройка не завершена' })
    await expect(banner).toContainText('Следующий шаг — источник сообщений.')
    await expect(
      page.getByRole('link', { name: 'Подключить источник', exact: true }),
    ).toHaveAttribute('href', '/onboarding')
    await banner.getByRole('link', { name: 'Продолжить настройку' }).click()
    await expect(page).toHaveURL(/\/onboarding\/channel$/)
    await expect(
      page.getByRole('heading', { name: 'Источник сообщений', exact: true }),
    ).toBeVisible()
  })

  test('Radar без источника не успокаивает, а ведёт к подключению', async ({ page }) => {
    await mockOwner(page, { emptyServiceCatalog: true })
    await page.route('**/api/v1/risks**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], nextCursor: null }),
      }),
    )
    await page.goto('/radar')
    await expect(
      page.getByRole('heading', { name: 'Источник сообщений не подключён' }),
    ).toBeVisible()
    await expect(page.getByText('Сейчас всё под контролем')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Подключить источник' })).toHaveAttribute(
      'href',
      '/integrations',
    )
    await expectNoAxeViolations(page)

    // Из пустого Radar переходим в «Интеграции» и открываем подключение Telegram.
    await page.getByRole('link', { name: 'Подключить источник' }).click()
    await page.getByRole('button', { name: 'Подключить Telegram' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Подключить Telegram' })
    await expect(dialog.getByLabel('Источник', { exact: true })).toHaveCount(0)
    await expect(dialog).not.toContainText(/webhook|CRM|Для разработчика/i)
    await dialog.getByLabel('Название подключения').fill('Telegram · переписка клиентов')
    await dialog.getByLabel('Токен бота').fill('123456789:AAHf1234567890abcdefghijklmnop')
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('Последний шаг в Telegram')).toBeVisible()
    await dialog.getByRole('button', { name: 'Готово' }).click()

    // С подключённым источником пустая лента снова говорит «всё под контролем».
    await page.goto('/radar')
    await expect(page.getByText('Сейчас всё под контролем')).toBeVisible()
    await expect(page.getByText('Источник сообщений не подключён')).toHaveCount(0)
  })

  test('без права администратора раздел закрыт нейтральным экраном', async ({ page }) => {
    const adminRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/admin/') && !request.url().endsWith('/admin/me')) {
        adminRequests.push(request.url())
      }
    })
    await page.goto('/admin/dead-letters')
    await expect(page.getByText('Раздел недоступен')).toBeVisible()
    await expect(page.getByText('Мёртвые письма')).toHaveCount(0)
    expect(adminRequests).toEqual([])
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Администрирование' })).toHaveCount(0)
    await page.goto('/account')
    await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Администрирование' })).toHaveCount(0)
  })

  test('этапы сделки: только разрешённые цели, конфликт при гонке и закрытие с подтверждением', async ({
    page,
  }) => {
    await page.goto(`/risks/${RISK_ID}`)
    const context = page.getByRole('region', { name: 'Этап сделки' })
    await expect(context.getByTestId('opportunity-stage')).toHaveText('Новая')
    // Этапы входят в общую историю рядом с обнаружением риска (Figma 212:2623).
    const timeline = page.getByRole('region', { name: 'История' }).getByRole('list', {
      name: 'История',
    })
    await expect(timeline.getByRole('listitem')).toHaveCount(2)
    await expect(timeline).toContainText('Сделка создана · Новая')
    await expect(timeline).toContainText('Правило')

    // Назад, тот же этап и преждевременный выигрыш не предлагаются.
    const select = context.getByLabel('Новый этап')
    const values = await select
      .locator('option')
      .evaluateAll((options) =>
        options.map((option) => (option as HTMLOptionElement).value).filter(Boolean),
      )
    expect(values).toEqual([
      'ENGAGED',
      'QUALIFYING',
      'PRICE_SENT',
      'WAITING_CUSTOMER',
      'WAITING_BUSINESS',
      'BOOKING_INTENT',
      'BOOKED',
      'LOST',
    ])
    await select.selectOption('ENGAGED')
    await context.getByRole('button', { name: 'Изменить этап' }).click()
    await expect(context.getByTestId('opportunity-stage')).toHaveText('В диалоге')
    await expect(timeline.getByRole('listitem')).toHaveCount(3)
    await expect(timeline.getByRole('listitem').first()).toContainText('Этап: Новая → В диалоге')
    await expect(timeline.getByRole('listitem').first()).toContainText('Вручную')

    // Гонка: сервер уже перевёл сделку дальше, а интерфейс ещё не перечитал её. Перечитывание
    // сделки удерживается, пока запрещённый переход не отправлен и не отклонён сервером: так
    // проверяются условия гонки, а не угадывается порядок событий.
    let releaseReread!: () => void
    const rereadGate = new Promise<void>((resolve) => (releaseReread = resolve))
    let heldReads = 0
    await page.route(`**/api/v1/opportunities/${OPPORTUNITY_ID}`, async (route) => {
      if (route.request().method() === 'GET') {
        heldReads += 1
        await rereadGate
      }
      await route.fallback()
    })
    const patchResponses: { stage: string; status: number }[] = []
    // Ошибка команды показывается только после перечитывания: удержание снимается сразу после ответа сервера.
    page.on('response', (response) => {
      const request = response.request()
      if (request.method() !== 'PATCH' || !request.url().includes(OPPORTUNITY_ID)) return
      patchResponses.push({
        stage: (request.postDataJSON() as { stage: string }).stage,
        status: response.status(),
      })
      releaseReread()
    })
    setOpportunityStage(page, 'BOOKED')
    // Перечитывание уже идёт (запрос удержан), но интерфейс ещё показывает прежний этап и прежний список.
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(() => heldReads).toBeGreaterThan(0)
    await expect(context.getByTestId('opportunity-stage')).toHaveText('В диалоге')
    await select.selectOption('QUALIFYING')
    await context.getByRole('button', { name: 'Изменить этап' }).click()
    // Сервер отклонил устаревший переход, интерфейс объяснил это и не выдал успех.
    await expect(context.getByRole('alert')).toContainText('Этап уже изменился')
    expect(patchResponses.filter((entry) => entry.stage === 'QUALIFYING')).toEqual([
      { stage: 'QUALIFYING', status: 409 },
    ])
    // Серверное состояние актуально, лишних ошибок нет, интерфейс работоспособен.
    await expect(context.getByTestId('opportunity-stage')).toHaveText('Записан')
    await expect(timeline).toContainText('AI')
    await expect(select).toHaveValue('')
    await expect(context.getByRole('button', { name: 'Изменить этап' })).toBeDisabled()
    // С момента сдвига сервера отправлен ровно один запрещённый переход, других записей нет.
    expect(patchResponses).toEqual([{ stage: 'QUALIFYING', status: 409 }])
    const afterConflict = await select
      .locator('option')
      .evaluateAll((options) =>
        options.map((option) => (option as HTMLOptionElement).value).filter(Boolean),
      )
    expect(afterConflict).toEqual(['WON', 'LOST'])

    // Закрытие требует подтверждения с последствиями; после него — только архив.
    await select.selectOption('LOST')
    await context.getByRole('button', { name: 'Изменить этап' }).click()
    const confirm = page.getByRole('dialog', { name: 'Перевести сделку в «Потеряна»?' })
    await expect(confirm).toContainText('вернуть её в работу нельзя')
    await confirm.getByRole('button', { name: 'Изменить этап' }).click()
    await expect(context.getByTestId('opportunity-stage')).toHaveText('Потеряна')
    const closed = await select
      .locator('option')
      .evaluateAll((options) =>
        options.map((option) => (option as HTMLOptionElement).value).filter(Boolean),
      )
    expect(closed).toEqual(['ARCHIVED'])
    await expectNoAxeViolations(page)
  })

  test('выбор этапа: перечитывание при том же этапе сохраняет выбор, смена этапа объясняется, недопустимое не уходит', async ({
    page,
  }) => {
    // Здесь нет повторов выбора и клика: каждый шаг выполняется один раз и обязан сойтись сам.
    let stageWrites = 0
    page.on('request', (request) => {
      if (!new URL(request.url()).pathname.endsWith(`/opportunities/${OPPORTUNITY_ID}`)) return
      if (request.method() === 'PATCH') stageWrites += 1
    })
    // Перечитывание вызывается событием online и считается выполненным по ПОЛУЧЕННОМУ ответу сделки.
    const reread = async () => {
      const answer = page.waitForResponse(
        (response) =>
          response.request().method() === 'GET' &&
          new URL(response.url()).pathname.endsWith(`/opportunities/${OPPORTUNITY_ID}`),
      )
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await answer
      // Дать интерфейсу применить пришедшие данные.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
      )
    }

    await page.goto(`/risks/${RISK_ID}`)
    const context = page.getByRole('region', { name: 'Этап сделки' })
    await expect(context.getByTestId('opportunity-stage')).toHaveText('Новая')
    const select = context.getByLabel('Новый этап')
    const transfer = context.getByRole('button', { name: 'Изменить этап' })

    // 1. Выбор переживает фоновое перечитывание при неизменном серверном этапе.
    await select.selectOption('QUALIFYING')
    await expect(transfer).toBeEnabled()
    await reread()
    await expect(context.getByTestId('opportunity-stage')).toHaveText('Новая')
    await expect(select).toHaveValue('QUALIFYING')
    await expect(transfer).toBeEnabled()
    await expect(context.getByText('выбор сброшен')).toHaveCount(0)

    // 2. Сервер перевёл сделку: переходы обновились, выбор сброшен с объяснением.
    setOpportunityStage(page, 'BOOKED')
    await reread()
    await expect(context.getByTestId('opportunity-stage')).toHaveText('Записан')
    await expect(select).toHaveValue('')
    await expect(transfer).toBeDisabled()
    await expect(context.getByRole('status').filter({ hasText: 'выбор сброшен' })).toContainText(
      '«Записан»',
    )
    const values = await select
      .locator('option')
      .evaluateAll((options) =>
        options.map((option) => (option as HTMLOptionElement).value).filter(Boolean),
      )
    expect(values).toEqual(['WON', 'LOST'])

    // 3. Недопустимый теперь переход не предлагается (список выше) и отправить нечем.
    await expect(select.locator('option[value="QUALIFYING"]')).toHaveCount(0)
    await expect(transfer).toBeDisabled()
    expect(stageWrites).toBe(0)
  })

  test('закрытие риска требует подтверждения и делает карточку только для чтения', async ({
    page,
  }) => {
    await page.goto(`/risks/${RISK_ID}`)
    await page.getByRole('button', { name: 'Закрыть риск' }).click()
    const dialog = page.getByRole('dialog', { name: 'Закрыть риск?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Отмена' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Записать действие' })).toBeVisible()

    await page.getByRole('button', { name: 'Закрыть риск' }).click()
    await page
      .getByRole('dialog', { name: 'Закрыть риск?' })
      .getByRole('button', { name: 'Закрыть риск' })
      .click()
    await expect(page.getByText('Риск закрыт. Новые действия по риску недоступны.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Записать действие' })).toHaveCount(0)
    await expect(page.getByText('Закрыт', { exact: true }).first()).toBeVisible()
  })

  test('неверный идентификатор риска даёт нейтральное «не найдено»', async ({ page }) => {
    await page.goto('/risks/not-a-uuid')
    await expect(page.getByRole('heading', { name: 'Риск не найден' })).toBeVisible()
    await page.getByRole('link', { name: 'Вернуться в Radar' }).click()
    await expect(page).toHaveURL(/\/radar$/)
  })

  test('гостевые страницы недоступны, выход возвращает на вход', async ({ page }) => {
    await page.goto('/login')
    await expect(page).toHaveURL(/\/radar$/)
    // На узких экранах действие «Выйти» находится в экранном меню Radar.
    if ((page.viewportSize()?.width ?? 1440) < 1024) {
      await page.getByRole('button', { name: 'Меню', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Меню', exact: true })).toBeVisible()
    }
    await page.getByRole('button', { name: 'Выйти' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(loginHeading(page)).toBeVisible()
  })
})

test.describe('менеджер организации', () => {
  test.beforeEach(async ({ page }) => mockOwner(page, { role: 'MANAGER' }))
})

test.describe('новый сотрудник', () => {
  test.beforeEach(async ({ page }) => mockOwner(page, { role: 'MANAGER', joinByInvitation: true }))

  test('принимает код приглашения и попадает в организацию', async ({ page }) => {
    await page.goto('/radar')
    // Без членств и права создавать организацию guard ведёт сразу к приглашению.
    await expect(page).toHaveURL(/\/invitations\/accept$/)
    await expectNoAxeViolations(page)

    const code = page.getByLabel('Код приглашения')
    await code.fill('short')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Код состоит из 43 символов')).toBeVisible()
    await code.fill(USED_INVITATION_CODE)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toContainText('Приглашение уже использовано')
    // Пробелы вокруг вставленного кода не мешают.
    await code.fill(`  ${INVITATION_CODE}  `)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Вы в команде' })).toBeVisible()
    // Форма исчезла вместе с полем: фокус на заголовке результата.
    await expect(page.getByRole('heading', { name: 'Вы в команде' })).toBeFocused()
    await expect(page.getByText(/Организация «Студия «Блик»» добавлена/)).toBeVisible()
    await expectNoAxeViolations(page)
    await page.getByRole('button', { name: 'Открыть рабочее пространство' }).click()
    await expect(page).toHaveURL(/\/radar$/)
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
  })
})

test.describe('администратор платформы', () => {
  test.beforeEach(async ({ page }) => mockOwner(page, { platformAdmin: true }))

  test('обзор, каталоги и мёртвые письма с командами восстановления', async ({ page }, info) => {
    await page.goto('/radar')
    // В администрирование по-прежнему переходим через «Аккаунт».
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    if ((page.viewportSize()?.width ?? 1440) < 1024) {
      await page.getByRole('button', { name: 'Меню', exact: true }).click()
    }
    await page
      .getByRole('link', { name: /^Аккаунт/ })
      .filter({ visible: true })
      .click()
    await expect(page).toHaveURL(/\/account$/)
    await page.getByRole('link', { name: 'Администрирование' }).first().click()
    await expect(page).toHaveURL(/\/admin$/)
    await expect(page.getByTestId('dead-unhandled')).toHaveText('4')
    await expect(page.getByTestId('snapshot-time')).toBeVisible()
    await expectNoAxeViolations(page)
    // Макетов у раздела нет: снимок обзора — часть отчёта о работе.
    await page.screenshot({ path: info.outputPath('mock-admin-overview.png'), fullPage: true })

    await page.getByRole('link', { name: 'Организации' }).click()
    const organizations = page.getByRole('table', { name: 'Организации' }).locator('tbody tr')
    await expect(organizations).toHaveCount(2)
    await expect(organizations.nth(1)).toContainText('Приостановлена')

    await page.getByRole('link', { name: 'Задания', exact: true }).click()
    await expect(page.getByRole('table', { name: 'Задания' }).locator('tbody tr')).toHaveCount(2)
    await page.getByLabel('Статус').selectOption('DEAD')
    await expect(page).toHaveURL(/status=DEAD/)
    await expect(page.getByRole('table', { name: 'Задания' }).locator('tbody tr')).toHaveCount(1)

    // Мёртвые письма: команда подтверждается с типом, объектом и организацией.
    await page.getByRole('link', { name: 'Мёртвые письма' }).click()
    const deadJobs = page.getByRole('list', { name: 'Мёртвые задания' }).getByRole('listitem')
    await expect(deadJobs).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('mock-admin-dead-letters.png'), fullPage: true })
    await deadJobs.first().getByRole('button', { name: 'Повторить' }).click()
    const confirm = page.getByRole('dialog', { name: 'Повторить: задание?' })
    await expect(confirm).toContainText(ADMIN_IDS.deadJob)
    await expect(confirm).toContainText(TENANT_ID)
    await confirm.getByRole('button', { name: 'Повторить' }).click()
    await expect(page.getByText('Мёртвых заданий нет')).toBeVisible()

    // Гонка: 409 объясняет, что объект уже изменился, успех не заявляется.
    await page.getByRole('tab', { name: /Событие outbox/ }).click()
    const deadEvents = page.getByRole('list', { name: 'Мёртвые события' }).getByRole('listitem')
    await expect(deadEvents).toHaveCount(1)
    failNextAdminCommand(page)
    await deadEvents.first().getByRole('button', { name: 'Отложить' }).click()
    const discard = page.getByRole('dialog', { name: 'Отложить: событие outbox?' })
    await discard.getByRole('button', { name: 'Отложить' }).click()
    await expect(discard.getByRole('alert')).toContainText('Состояние уже изменилось')
    await discard.getByRole('button', { name: 'Отмена' }).click()
    await expect(deadEvents).toHaveCount(1)
    await deadEvents.first().getByRole('button', { name: 'Отложить' }).click()
    await page
      .getByRole('dialog', { name: 'Отложить: событие outbox?' })
      .getByRole('button', { name: 'Отложить' })
      .click()
    await expect(page.getByText('Мёртвых событий нет')).toBeVisible()
    await expectNoAxeViolations(page)
  })

  test('AI, потребление, трассировка и администраторы показывают только метаданные', async ({
    page,
  }) => {
    await page.goto('/admin/ai')
    await expect(page.getByRole('list', { name: 'AI-узлы' }).getByRole('listitem')).toHaveCount(2)
    await expect(page.getByRole('table', { name: 'Прогоны' }).locator('tbody tr')).toHaveCount(2)
    await page.getByLabel('Организация (UUID)').nth(1).fill(TENANT_ID)
    await page.getByLabel('Переписка (UUID)').fill(CONVERSATION_ID)
    await page.getByRole('button', { name: 'Показать' }).click()
    const summary = page.getByTestId('conversation-summary')
    await expect(summary).toContainText('service_interest')
    // Значение факта показано как текст: разметка внутри не исполняется.
    await expect(summary).toContainText('<script>alert(1)</script>')
    await expect(summary).toContainText('слабый')

    await page.goto('/admin/usage')
    await expect(
      page.getByRole('table', { name: 'Потребление по организациям' }).locator('tbody tr'),
    ).toHaveCount(1)
    await page.getByLabel('Начало (UTC)').fill('2026-09-30')
    await page.getByLabel('Конец (UTC)').fill('2026-09-01')
    await expect(page.getByRole('alert')).toContainText('Дата начала позже даты окончания')

    await page.goto('/admin/trace')
    await page.getByLabel('Организация (UUID)').fill(TENANT_ID)
    await page.getByLabel('Сообщение (UUID)').fill(TENANT_ID)
    await page.getByRole('button', { name: 'Построить трассу' }).click()
    await expect(page.getByText('Сообщение не найдено')).toBeVisible()
    await page.getByLabel('Сообщение (UUID)').fill(ADMIN_IDS.message)
    await page.getByRole('button', { name: 'Построить трассу' }).click()
    await expect(page.getByRole('heading', { name: 'Бизнес-артефакты' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Риски' }).getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('list', { name: 'Выручка' })).toContainText('31\u00a0000\u00a0₽')
    await expectNoAxeViolations(page)

    await page.goto('/admin/admins')
    const admins = page
      .getByRole('list', { name: 'Администраторы платформы' })
      .getByRole('listitem')
    await expect(admins).toHaveCount(2)
    await page.getByLabel('Электронная почта').fill('night@example.test')
    await page.getByRole('button', { name: 'Выдать право' }).click()
    await expect(page.getByText('Право выдано: night@example.test')).toBeVisible()
    await expect(admins).toHaveCount(3)
    const other = admins.filter({ hasText: 'Дежурный инженер' })
    await other.getByRole('button', { name: 'Отозвать' }).click()
    const revoke = page.getByRole('dialog', { name: 'Отозвать право администратора?' })
    await expect(revoke).toContainText('ops@example.test')
    await revoke.getByRole('button', { name: 'Отозвать' }).click()
    await expect(other).toContainText('Отозвано')
    await expect(other.getByRole('button', { name: 'Отозвать' })).toHaveCount(0)
  })
})

/**
 * Оболочка C Radar (ТЗ RADAR-LAYOUT, AC-RADAR-LAYOUT-01–16): размещение действий по ширинам,
 * меню-панель и сохранённое представление ленты. Геометрию в пикселях сверяет визуальная
 * съёмка; здесь — поведение, доступные имена и размеры областей нажатия.
 */
test.describe('оболочка Radar C', () => {
  test.beforeEach(async ({ page }) => mockOwner(page))

  test('дата появляется только с часовым поясом организации; ошибка — не дата UTC', async ({
    page,
  }) => {
    await page.route('**/api/v1/organization', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL', message: '', traceId: 't' } }),
      }),
    )
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    const context = page.getByRole('main').getByText(/Студия «Блик»\s+\/\s+Все точки/)
    await expect(context).toBeVisible()
    // Строка контекста без даты; даты карточек рисков сюда не относятся.
    await expect(context.locator('..').getByText(/\d{4} · \d{2}:\d{2}/)).toHaveCount(0)
    await expect(context.locator('..').getByText(/UTC/)).toHaveCount(0)
  })
})

// D4 navigation regression: identical names never choose the destination.
for (const role of ['OWNER', 'MANAGER'] as const) {
  test(`D4 два одноимённых клиента: ID, возврат, поиск и scroll ${role}`, async ({ page }) => {
    const width = test.info().project.use.isMobile ? 390 : 1440

    await page.setViewportSize({
      width,
      height: width === 390 ? 844 : 700,
    })
    await mockOwner(page, { role })
    await keepEventStreamOpen(page)
    await page.goto('/radar')
    // Reuse the existing mock read contract; do not add or mutate a shared fixture.
    const seed = await page.evaluate(
      async ({ id, tenant }) => {
        const response = await fetch(`/api/v1/risks/${id}`, {
          headers: { 'X-Tenant-ID': tenant },
        })
        return response.json()
      },
      { id: RISK_ID, tenant: TENANT_ID },
    )
    const secondRiskId = '01990000-0000-7000-8000-000000000302'
    const secondConversationId = '01990000-0000-7000-8000-000000000602'
    const details = ['Центр', 'Север'].map((place, index) => ({
      ...seed,
      risk: {
        ...seed.risk,
        id: index ? secondRiskId : RISK_ID,
        severity: 'CRITICAL',
        locationId: `01990000-0000-7000-8000-00000000020${index + 1}`,
      },
      contact: {
        ...seed.contact,
        id: `01990000-0000-7000-8000-00000000070${index + 1}`,
        displayName: 'Дмитрий Соколов',
      },
      conversation: { ...seed.conversation, id: index ? secondConversationId : CONVERSATION_ID },
      channel: {
        ...seed.channel,
        provider: 'VK_COMMUNITY',
        connectionId: `01990000-0000-7000-8000-00000000090${index + 1}`,
        name: index ? 'Продажи Севера' : 'Продажи Центра',
      },
      externalLink: { url: null, kind: null, unavailableReason: 'PROVIDER_UNSUPPORTED' },
    }))
    await page.route('**/api/v1/locations', (route) =>
      route.fulfill({
        json: {
          items: details.map((detail, index) => ({
            id: detail.risk.locationId,
            name: index ? 'Север' : 'Центр',
          })),
        },
      }),
    )
    await page.route(/\/api\/v1\/risks(?:\?|$)/, (route) =>
      route.fulfill({ json: { items: details, nextCursor: null } }),
    )
    for (const detail of details) {
      await page.route(`**/api/v1/risks/${detail.risk.id}`, (route) =>
        route.fulfill({ json: detail }),
      )
    }
    await page.route(/\/api\/v1\/conversations(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          items: details.map((detail) => ({
            conversation: {
              id: detail.conversation.id,
              locationId: detail.risk.locationId,
              status: 'ACTIVE',
              lastMessageAt: detail.conversation.lastMessage.sentAt,
            },
            contact: detail.contact,
            channel: detail.channel,
            lastMessage: detail.conversation.lastMessage,
            activeRisks: { count: 1, maxSeverity: 'CRITICAL' },
            externalLink: detail.externalLink,
          })),
          nextCursor: null,
        },
      }),
    )
    for (const detail of details) {
      await page.route(`**/api/v1/conversations/${detail.conversation.id}`, (route) =>
        route.fulfill({
          json: {
            conversation: {
              id: detail.conversation.id,
              locationId: detail.risk.locationId,
              status: 'ACTIVE',
            },
            contact: detail.contact,
            channel: detail.channel,
            externalLink: detail.externalLink,
          },
        }),
      )
      await page.route(`**/api/v1/conversations/${detail.conversation.id}/messages**`, (route) =>
        route.fulfill({ json: { items: [], nextCursor: null } }),
      )
    }
    const writes: string[] = []
    page.on('request', (request) => {
      if (['POST', 'PATCH', 'DELETE'].includes(request.method()) && /\/risks\//.test(request.url()))
        writes.push(request.url())
    })
    for (const [index, detail] of details.entries()) {
      await page.goto('/radar?severity=CRITICAL')
      await expect(riskCards(page)).toHaveCount(2)
      const card = page.locator(`[data-risk-id="${detail.risk.id}"]`)
      await expect(card).toContainText(detail.channel.name)
      await card.scrollIntoViewIfNeeded()
      const top = await page.evaluate(() => scrollY)
      await openRisk(page, detail.risk.id).click()
      await expectWorkspaceURL(page, `/risks/${detail.risk.id}`, {
        returnTo: '/radar?severity=CRITICAL',
      })
      const riskPath = `/risks/${detail.risk.id}?returnTo=/radar?severity=CRITICAL`
      await page.getByRole('link', { name: 'Открыть переписку', exact: true }).click()
      await expectWorkspaceURL(page, `/conversations/${detail.conversation.id}`, {
        riskReturn: riskPath,
      })
      const thread = page.locator('[aria-labelledby=conversation-title]')
      await expect(thread).toContainText(
        `VK · ${detail.channel.name} · ${index ? 'Север' : 'Центр'}`,
      )
      await expect(thread).toContainText(
        'Только просмотр. Ответьте клиенту от имени сообщества в VK.',
      )
      await page
        .getByRole('link', { name: 'К риску', exact: true })
        .filter({ visible: true })
        .click()
      await expectWorkspaceURL(page, `/risks/${detail.risk.id}`, {
        returnTo: '/radar?severity=CRITICAL',
      })
      await page.getByRole('link', { name: 'К рискам', exact: true }).click()
      await expectWorkspaceURL(page, '/radar', { severity: 'CRITICAL' })
      await expect(card).toContainText('Новый')
      await expect
        .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - top))
        .toBeLessThanOrEqual(1)
    }
    expect(writes).toEqual([])
    await page.goto('/conversations?search=Дмитрий&withRisk=true')
    const list = page.getByRole('list', { name: 'Список диалогов' })
    await expect(list.getByRole('link')).toHaveCount(2)
    await list.locator(`a[href*="${secondConversationId}"]`).click()
    await expectWorkspaceURL(page, `/conversations/${secondConversationId}`, {
      search: 'Дмитрий',
      withRisk: 'true',
    })
    await expect(page.locator('[aria-labelledby=conversation-title]')).toContainText(
      'Продажи Севера',
    )
    await expect(page.locator('input[name=search]')).toHaveValue('Дмитрий')
  })
}
