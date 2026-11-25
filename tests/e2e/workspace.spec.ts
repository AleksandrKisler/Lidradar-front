import { expect, test, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  CONVERSATION_ID,
  mockGuest,
  mockOwner,
  OPPORTUNITY_ID,
  RISK_ID,
  TENANT_ID,
  confirmTelegramLink,
  INVITATION_CODE,
  USED_INVITATION_CODE,
  failNextMemberCommand,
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
  await expect(
    page.getByRole('heading', {
      name: 'График · Студия на Тверской',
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
  await expect(page).toHaveURL(/\/onboarding\/location$/)
}

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(violations).toEqual([])
}

async function openSettingsSection(page: Page, name: string) {
  const select = page.locator('button#settings-section')
  if (await select.isVisible()) {
    await select.click()
    await page
      .getByRole('dialog', { name: 'Разделы настроек' })
      .getByRole('link', { name, exact: true })
      .click()
  } else {
    await page
      .getByRole('navigation', { name: 'Разделы настроек' })
      .getByRole('link', { name, exact: true })
      .click()
  }
}

async function expectSettingsSection(page: Page, name: string) {
  const select = page.locator('button#settings-section')
  if (await select.isVisible())
    await expect(select).toHaveAccessibleName(`Раздел настроек: ${name}`)
  else {
    await expect(
      page
        .getByRole('navigation', { name: 'Разделы настроек' })
        .getByRole('link', { name, exact: true }),
    ).toHaveAttribute('aria-current', 'page')
  }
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

  test('неизвестный адрес показывает страницу 404', async ({ page }) => {
    await page.goto('/missing-page')
    await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible()
    await page.getByRole('link', { name: 'Вернуться в Radar' }).click()
    await expect(page).toHaveURL(/\/login$/)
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

  test('Telegram в меню: статус подключения не показывается ни по какому агрегату', async ({
    page,
  }) => {
    // Агрегат liveConnections считает и источники в ERROR, telegramLinked — личные уведомления:
    // ни то ни другое не доказывает исправность конкретного источника переписки.
    await mockOwner(page, { events: 'unavailable' })
    await page.route('**/api/v1/organization/onboarding', (route) => {
      return route.fulfill({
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
            telegramLinked: true,
          },
          computedAt: '2026-10-23T12:00:00Z',
        }),
      })
    })
    await page.goto('/radar')
    if ((page.viewportSize()?.width ?? 0) < 1024) {
      await page.getByRole('button', { name: 'Меню' }).click()
    }
    await expect(page.getByText('1 точка').filter({ visible: true })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Telegram' })).toHaveCount(0)
    await expect(page.getByText('Подключён', { exact: true })).toHaveCount(0)
    // Путь к управлению источниками остаётся в навигации.
    await expect(
      page.getByRole('link', { name: 'Интеграции', exact: true }).filter({ visible: true }),
    ).toBeVisible()
  })

  test('Radar на телефоне: inline фильтры, те же карточки и доступное меню', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    // D4 phone: разделы в меню, фильтры прямо над лентой.
    await expect(page.getByRole('navigation', { name: 'Разделы' })).toHaveCount(0)
    const trigger = page.getByRole('button', { name: 'Меню', exact: true })
    await trigger.press('Enter')
    const menu = page.getByRole('dialog', { name: 'Меню', exact: true })
    await expect(menu).toBeVisible()
    expect((await menu.boundingBox())!.width).toBe(344)
    const rows = menu.getByRole('navigation', { name: 'Разделы' }).getByRole('link')
    await expect(rows).toHaveCount(4)
    for (const row of await rows.all()) expect((await row.boundingBox())!.height).toBe(52)
    await expect(menu.getByText('Рабочее пространство', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden')
    await page.mouse.click(370, 600)
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    await trigger.press('Enter')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden')

    await page.getByRole('combobox', { name: 'Важность', exact: true }).selectOption('CRITICAL')
    await expect(page).toHaveURL(/severity=CRITICAL/)
    // На телефоне список — те же карточки (Figma 630:7726), поэтому переключателя нет (630:7247):
    // ни горизонтальной прокрутки, ни потери ссылки.
    await expect(page.getByRole('group', { name: 'Представление' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Список' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Разобрать риск: Дмитрий Соколов/ })).toBeVisible()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  })

  test('окна UiDialog: Tab и Option+Tab удерживают фокус в меню, подтверждении риска и форме приглашения', async ({
    page,
    browserName,
  }) => {
    // Codex-R2, пункт 2: в WebKit Tab пропускает кнопки и ссылки (их обходит Option+Tab), и без
    // собственного обхода фокус уходил из окна за подложку.
    const keys = (browserName === 'webkit' ? ['Tab', 'Alt+Tab'] : ['Tab']).flatMap((tab) => [
      tab,
      `Shift+${tab}`,
    ])
    async function expectTabCycle(dialog: Locator, presses: number): Promise<void> {
      for (const key of keys) {
        for (let index = 0; index < presses; index += 1) {
          await page.keyboard.press(key)
          const inside = await dialog.evaluate((element) =>
            element.contains(document.activeElement),
          )
          expect(inside, `${key} №${index + 1}`).toBe(true)
        }
      }
    }
    /** Открывает окно с клавиатуры: так возврат фокуса проверяется одинаково во всех движках. */
    async function openWithKeyboard(trigger: Locator): Promise<void> {
      await trigger.focus()
      await page.keyboard.press('Enter')
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()

    const menuButton = page.getByRole('button', { name: 'Меню' })
    await openWithKeyboard(menuButton)
    const menu = page.getByRole('dialog', { name: 'Меню' })
    await expect(menu).toBeVisible()
    await expectTabCycle(menu, 12)
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(menuButton).toBeFocused()

    // Отдельного filter-dialog в D4 нет: проверяем существующий confirm-dialog риска.
    await page.goto(`/risks/${RISK_ID}`)
    const closeRiskButton = page.getByRole('button', { name: 'Закрыть риск…', exact: true })
    await openWithKeyboard(closeRiskButton)
    const closeRisk = page.getByRole('dialog', { name: 'Закрыть риск?', exact: true })
    await expect(closeRisk).toBeVisible()
    await expectTabCycle(closeRisk, 8)
    await page.keyboard.press('Escape')
    await expect(closeRisk).toBeHidden()
    await expect(closeRiskButton).toBeFocused()

    // Форма с полями и кнопками нижней панели.
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/settings/team')
    await expect(page.getByRole('heading', { name: 'Команда и доступ' })).toBeVisible()
    const inviteButton = page.getByRole('button', { name: 'Пригласить участника' })
    await openWithKeyboard(inviteButton)
    const invite = page.getByRole('dialog', { name: 'Пригласить участника' })
    await expect(invite).toBeVisible()
    await expectTabCycle(invite, 6)
    // Клик снаружи закрывает окно, пока нет отправки.
    await page.mouse.click(5, 5)
    await expect(invite).toBeHidden()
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

  test('карточка риска: порядок Tab совпадает с порядком секций, дубликатов нет, черновик переживает смену ширины', async ({
    page,
    browserName,
  }) => {
    type Stop = { name: string; radioGroup: string | null; x: number; y: number }
    const tabStops = async (key: 'Tab' | 'Shift+Tab', limit: number): Promise<Stop[]> => {
      const stops: Stop[] = []
      for (let index = 0; index < limit; index += 1) {
        await page.keyboard.press(key)
        const stop = await page.evaluate(() => {
          const element = document.activeElement as HTMLElement | null
          if (!element || !element.closest('main')) return null
          // Порядок секций важнее порядка внутри секции: формы в ней могут стоять рядом.
          let section: HTMLElement = element
          for (let node: HTMLElement | null = element; node; node = node.parentElement) {
            if (node.matches('section[aria-labelledby]')) section = node
          }
          const box = section.getBoundingClientRect()
          const name =
            element.getAttribute('aria-label') ||
            (element as HTMLInputElement).labels?.[0]?.textContent ||
            element.textContent ||
            element.id
          return {
            name: (name ?? '').trim().slice(0, 40),
            radioGroup: element.matches('input[type="radio"]')
              ? `native-radio:${(element as HTMLInputElement).name}`
              : null,
            x: box.left,
            y: box.top + scrollY,
          }
        })
        if (!stop) break
        stops.push(stop)
      }
      return stops
    }
    const sortedBy = (values: number[]) =>
      values.every((v, i) => i === 0 || v >= values[i - 1]! - 2)

    // Готовность после смены ширины — наблюдаемый признак, а не пауза. Событие смены ширины приходит
    // в браузер асинхронно после setViewportSize (особенно в WebKit/mobile), и только после него секции
    // переезжают между контейнерами. Пока они не переехали, Tab-обход описывает прежнюю раскладку.
    const resizeTo = async (width: number, height = 900) => {
      await page.setViewportSize({ width, height })
      const slot = width < 1024 ? 'flat' : 'left'
      await expect(
        page.locator(`[data-slot="${slot}"]`).getByRole('button', { name: 'Записать действие' }),
      ).toHaveCount(1)
    }
    const focusRefresh = async () => {
      const refresh = page.getByRole('button', { name: 'Обновить' })
      await refresh.focus()
      await expect(refresh).toBeFocused()
    }

    // Независимая native fixture определяет Tab policy текущего браузера/OS:
    // macOS WebKit может пропускать radio при обычном Tab целиком. Продукт
    // должен сохранять native policy, а не зависеть от платформы runner.
    await page.setContent(`
      <form>
        <input id="native-before">
        <input type="radio" name="native-verdict" value="first">
        <input type="radio" name="native-verdict" value="last">
        <input id="native-after">
      </form>
    `)
    await page.locator('#native-before').focus()
    await page.keyboard.press('Tab')
    const nativeEntry = await page.evaluate(() => {
      const active = document.activeElement as HTMLInputElement
      return active.type === 'radio' ? 'radio' : active.id
    })
    expect(['radio', 'native-after']).toContain(nativeEntry)
    const nativeRadioStops = nativeEntry === 'radio' ? 1 : 0

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/risks/${RISK_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Нет ответа клиенту' })).toBeVisible()
    await resizeTo(1280)
    // Один экземпляр каждой формы при любой ширине.
    for (const width of [390, 834, 1023, 1024, 1280]) {
      await resizeTo(width)
      await expect(page.getByRole('button', { name: 'Записать действие' })).toHaveCount(1)
      await expect(page.getByRole('button', { name: 'Получить рекомендацию' })).toHaveCount(1)
      await expect(page.getByRole('button', { name: 'Закрыть риск…' })).toHaveCount(1)
    }

    for (const width of [390, 834, 1023, 1024, 1280]) {
      await resizeTo(width)
      const narrow = width < 1024
      await focusRefresh()
      const forward = await tabStops('Tab', 60)
      // WebKit по умолчанию не ставит Tab-фокус на кнопки и ссылки: остаются только поля форм.
      expect(forward.length, `${width}: в карточке есть управляемые элементы`).toBeGreaterThan(
        browserName === 'webkit' ? 3 : 8,
      )
      if (narrow) {
        // Один столбец: фокус идёт сверху вниз, как секции на экране.
        expect(
          sortedBy(forward.map((stop) => stop.y)),
          `${width}: Tab ${JSON.stringify(forward.map((s) => s.name))}`,
        ).toBe(true)
      } else {
        // Две колонки: внутри каждой — сверху вниз (левая — по самому левому краю).
        const leftEdge = Math.min(...forward.map((stop) => stop.x))
        // Порядок между колонками: левая целиком, затем правая, затем «Оценка сигнала» на всю ширину.
        const pattern = forward
          .map((stop) => (stop.x < leftEdge + 100 ? 'L' : 'R'))
          .join('')
          .replace(/(.)\1+/g, '$1')
        expect(pattern, `${width}: порядок колонок`).toBe('LRL')
        for (const column of [
          forward.filter((stop) => stop.x < leftEdge + 100),
          forward.filter((stop) => stop.x >= leftEdge + 100),
        ]) {
          expect(sortedBy(column.map((stop) => stop.y)), `${width}: колонка`).toBe(true)
        }
      }
      // Последнее нажатие Tab вышло за пределы main; Shift+Tab возвращает элементы в обратном порядке.
      expect(forward.length).toBeLessThan(60)
      // Shift+Tab начинается с того же места, откуда вышел прямой проход: после выхода из документа
      // страница снова получает фокус, и обратный проход стартует с первого элемента после main.
      const backward = await tabStops('Shift+Tab', forward.length)
      // Native unselected radio — один Tab-stop группы. Linux WebKit входит с конца
      // по Shift+Tab, macOS может входить с начала (W3C APG radio pattern, Note):
      // https://www.w3.org/WAI/ARIA/apg/patterns/radio/
      // Проверяем точный обратный порядок групп/остальных элементов и отдельно
      // единственный stop группы, первый radio вперёд и допустимый крайний назад.
      const radios = page.locator('input[type="radio"][name="verdict"]')
      await expect(radios).toHaveCount(2)
      await expect(page.locator('input[type="radio"][name="verdict"]:checked')).toHaveCount(0)
      const radioNames = await radios.evaluateAll((inputs) =>
        inputs.map((input) =>
          ((input as HTMLInputElement).labels?.[0]?.textContent ?? '').trim().slice(0, 40),
        ),
      )
      const forwardRadio = forward.filter((stop) => stop.radioGroup === 'native-radio:verdict')
      const backwardRadio = backward.filter((stop) => stop.radioGroup === 'native-radio:verdict')
      expect(forwardRadio).toHaveLength(nativeRadioStops)
      expect(backwardRadio).toHaveLength(nativeRadioStops)
      if (nativeRadioStops) {
        expect(forwardRadio[0]!.name).toBe(radioNames[0])
        expect(radioNames).toContain(backwardRadio[0]!.name)
      }
      const tabIdentity = (stop: Stop) => stop.radioGroup ?? stop.name
      expect(backward.map(tabIdentity)).toEqual(forward.map(tabIdentity).reverse())
    }

    // Черновик формы и состояние переживают смену раскладки.
    await resizeTo(1280)
    await page.getByLabel('Что вы сделали').selectOption('CALL')
    await page.getByLabel('Заметка').first().fill('Черновик заметки')
    await page.getByLabel('Заметка').first().focus()
    await resizeTo(390, 844)
    await expect(page.getByLabel('Заметка').first()).toHaveValue('Черновик заметки')
    await expect(page.getByLabel('Заметка').first()).toBeFocused()
    await expect(page.getByLabel('Что вы сделали')).toHaveValue('CALL')
    await resizeTo(1280)
    await expect(page.getByLabel('Заметка').first()).toHaveValue('Черновик заметки')
  })

  test('дерево доступности: даты карточки, порядок секций, подсказки заметок, выход с клавиатуры', async ({
    page,
  }) => {
    // Проверка по дереву доступности браузера; это не замена прохода с VoiceOver.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/radar')
    const card = page.getByRole('listitem').filter({ hasText: 'Дмитрий Соколов' }).first()
    const snapshot = await card.ariaSnapshot()
    expect(snapshot).toContain('Срок по правилу')
    expect(snapshot).toContain('Риск обнаружен')
    expect(snapshot).toMatch(/\d{4} · \d{2}:\d{2} МСК/)
    expect(snapshot).not.toContain('Ожидание с')
    await expect(card.getByRole('link', { name: 'Разобрать риск: Дмитрий Соколов' })).toBeVisible()

    await page.goto(`/risks/${RISK_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Нет ответа клиенту' })).toBeVisible()
    // Порядок заголовков секций в дереве = порядок на узком экране.
    const headings = await page
      .getByRole('main')
      .getByRole('heading', { level: 2 })
      .allTextContents()
    expect(headings.map((text) => text.trim())).toEqual([
      'Почему это риск',
      'Переписка',
      'Потенциал сделки',
      'Рекомендация',
      'Работа по риску',
      'История',
      'Этап сделки',
      'Оценка сигнала',
    ])
    // Подсказка про заметки связана с полем, а не только нарисована рядом.
    for (const name of ['Заметка · необязательно']) {
      const notes = page.getByLabel(name)
      await expect(notes).toHaveCount(2)
      await expect(notes.first()).toHaveAccessibleDescription(
        'Повторный просмотр заметок пока недоступен',
      )
      await expect(notes.last()).toHaveAccessibleDescription(
        'Повторный просмотр заметок пока недоступен',
      )
    }
    await expect(page.getByRole('group', { name: 'Последний исход сделки' })).toContainText(
      'Исход не записан',
    )

    // Выход на телефоне — прежним путём через аккаунт (оболочка C, Figma 1048:9359): ссылка
    // аккаунта и «Выйти» на его странице срабатывают с клавиатуры.
    const account = page.locator('footer.package-profile').getByRole('link', { name: /^Аккаунт/ })
    await account.focus()
    await expect(account).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/account$/)
    const logout = page.getByRole('button', { name: 'Выйти' })
    await logout.focus()
    await expect(logout).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('«Выйти» в шапке Radar достижимо Tab и срабатывает с клавиатуры', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'WebKit не ставит Tab-фокус на кнопки по умолчанию')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/radar')
    const logout = page.getByRole('button', { name: 'Выйти' })
    await logout.focus()
    await expect(logout).toBeFocused()
    // Шапка оболочки C (Figma 27:2809): обратным Tab от «Выйти» — «Настройки», затем «Аккаунт»;
    // прямым возвращаемся на кнопку.
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('link', { name: 'Настройки' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('link', { name: /Аккаунт/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(logout).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('боковая панель D4 сохраняет inset, glass и доступность при прокрутке длинной страницы', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 700 })
    await page.goto(`/risks/${RISK_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Нет ответа клиенту' })).toBeVisible()
    const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight)
    expect(pageHeight).toBeGreaterThan(1500)
    // Панель — sticky на высоту окна: проверяем геометрию и то, что лежит в нижней левой точке окна.
    for (const y of [0, 600, pageHeight]) {
      await page.evaluate((top) => window.scrollTo(0, top), y)
      const box = await page.evaluate(() => {
        const aside = document.querySelector('aside')!
        const rect = aside.getBoundingClientRect()
        return {
          top: Math.round(rect.top),
          bottom: Math.round(rect.bottom),
          height: Math.round(rect.height),
          inner: window.innerHeight,
          bg: getComputedStyle(aside).backgroundColor,
          // Альфа-канал фона независимо от формата записи цвета (rgb, oklab, color-mix…).
          alpha: (() => {
            const context = document.createElement('canvas').getContext('2d')!
            context.clearRect(0, 0, 1, 1)
            context.fillStyle = getComputedStyle(aside).backgroundColor
            context.fillRect(0, 0, 1, 1)
            return context.getImageData(0, 0, 1, 1).data[3]!
          })(),
          // Что реально лежит в левой нижней точке окна — сама панель.
          hit: document.elementFromPoint(rect.left + 20, rect.bottom - 4)?.closest('aside') != null,
        }
      })
      expect(box.top, `scroll ${y}`).toBe(21)
      expect(box.bottom, `scroll ${y}`).toBe(box.inner - 21)
      expect(box.height, `scroll ${y}`).toBe(box.inner - 42)
      expect(box.hit, `scroll ${y}: в нижней левой точке окна лежит панель`).toBe(true)
      // D4 glass: rgba(255,255,255,.48), canvas alpha round(.48*255)=122.
      expect(box.alpha, `scroll ${y}: ${box.bg}`).toBe(122)
    }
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
    const dialog = page.getByRole('dialog', { name: 'Подтвердить оплату' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Сумма оплаты')).toHaveValue('31000.00')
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
    await dialog.getByLabel('Я подтверждаю, что оплата получена').check()
    await dialog.getByRole('button', { name: 'Подтвердить 5 000 ₽' }).click()
    const conflict = dialog.getByRole('alert')
    await expect(conflict).toContainText('Возвращённая выручка уже учтена')
    await expect(conflict).toContainText('Сверьте учтённую выручку в аналитике')
    await expect(conflict.getByRole('link', { name: 'Открыть аналитику' })).toBeVisible()
    await expect(dialog.getByRole('radio', { name: /Возвращённая выручка/ })).toBeChecked()
    await expect(
      dialog.getByRole('button', { name: 'Подтвердить как обычную оплату' }),
    ).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Подтвердить 5 000 ₽' })).toBeDisabled()
    await expectNoAxeViolations(page)
    await dialog.getByRole('button', { name: 'Отмена' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('region', { name: 'Потенциал сделки' })).toContainText('31 000 ₽')

    // Отдельный дополнительный платёж подтверждается в новой форме и по явному выбору связи.
    await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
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

  test('оценка сигнала: подтверждение, затем ложное срабатывание с каскадом', async ({ page }) => {
    await page.goto(`/risks/${RISK_ID}`)
    const panel = page.getByRole('region', { name: 'Оценка сигнала' })
    await panel.getByRole('radio', { name: /Риск подтвердился/ }).check()
    await panel.getByRole('button', { name: 'Записать оценку' }).click()
    await expect(panel.getByText('Оценка записана')).toBeVisible()
    await expect(panel.getByText('не войдёт в набор для обучения')).toBeVisible()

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
    await expect(page.getByText('Риск закрыт: история доступна только для чтения.')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Этап сделки' })).toContainText('Потеряна')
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

  test('из карточки риска открывается переписка', async ({ page }) => {
    await page.goto(`/risks/${RISK_ID}`)
    await page.getByRole('link', { name: 'Открыть переписку' }).click()
    await expectWorkspaceURL(page, `/conversations/${CONVERSATION_ID}`, {
      riskReturn: `/risks/${RISK_ID}`,
    })
    await expect(page.getByRole('heading', { name: 'Дмитрий Соколов' })).toBeVisible()
  })

  test('настройки: компания, точка, график и услуги', async ({ page, browserName }) => {
    await page.goto('/settings')
    await expect(page).toHaveURL(/\/settings\/company$/)
    await expect(page.getByRole('heading', { name: 'Компания и график' })).toBeVisible()
    await expect(
      page.getByRole('status').filter({ hasText: /Настройка не завершена/ }),
    ).toHaveCount(0)
    await expectNoAxeViolations(page)

    // Название компании сохраняется без подтверждения, валюта — с предупреждением.
    await page.getByLabel('Название компании').fill('Студия «Блик» и партнёры')
    await page.getByRole('button', { name: 'Сохранить компанию' }).click()
    await expect(page.getByText('Настройки компании сохранены.')).toBeVisible()
    await page.getByLabel('Основная валюта').selectOption('KZT')
    await page.getByRole('button', { name: 'Сохранить компанию' }).click()
    const currencyDialog = page.getByRole('dialog', { name: 'Изменить валюту и часовой пояс?' })
    await expect(currencyDialog).toContainText('Новая валюта не пересчитывает прежние суммы')
    await currencyDialog.getByRole('button', { name: 'Оставить прежние' }).click()
    await expect(currencyDialog).toHaveCount(0)
    await expect(page.getByLabel('Основная валюта')).toHaveValue('RUB')

    // Новая точка через диалог появляется в списке.
    const addLocation = page.getByRole('button', { name: 'Добавить точку' })
    await expect(addLocation).toBeEnabled()
    await addLocation.click()
    const locationDialog = page.getByRole('dialog', { name: 'Добавить точку' })
    await expect(locationDialog).toBeVisible()
    // Фокус не уходит за подложку ни по Tab, ни в WebKit по Option+Tab (кнопки и ссылки).
    const tabs = browserName === 'webkit' ? ['Tab', 'Alt+Tab'] : ['Tab']
    for (const key of tabs.flatMap((tab) => [tab, `Shift+${tab}`]))
      for (let index = 0; index < 10; index += 1) {
        await page.keyboard.press(key)
        expect(
          await locationDialog.evaluate((dialog) => dialog.contains(document.activeElement)),
          `${key} №${index + 1}`,
        ).toBe(true)
      }
    await locationDialog.getByLabel('Название точки').fill('Студия на Пресне')
    await locationDialog.getByLabel('Нет ответа', { exact: true }).fill('45')
    await locationDialog.getByRole('button', { name: 'Добавить точку' }).click()
    await expect(locationDialog.getByRole('button', { name: 'ОК', exact: true })).toBeVisible()
    await locationDialog.getByRole('button', { name: 'ОК', exact: true }).click()
    await expect(page.getByRole('list', { name: 'Список точек' })).toContainText('Студия на Пресне')
    // Пороги доступны в диалоге; в карточке — график и статус точки.
    const created = page
      .getByRole('list', { name: 'Список точек' })
      .getByRole('listitem')
      .filter({ hasText: 'Студия на Пресне' })
    await expect(created).not.toContainText('Порог ответа')
    await expect(page.locator('input[name=opens-1]')).toBeVisible()
    const activePoint = created.getByRole('button')
    await expect(activePoint).toHaveAccessibleName('Студия на Пресне Активна')
    const originalPoint = page.getByRole('button', {
      name: 'Студия на Тверской Активна',
      exact: true,
    })
    await expect(originalPoint).toHaveAttribute('aria-pressed', 'true')
    await activePoint.click()
    await page.getByRole('button', { name: 'Изменить точку', exact: true }).click()
    const editDialog = page.getByRole('dialog', { name: 'Изменить точку' })
    await editDialog.getByLabel('Состояние точки').selectOption('inactive')
    await editDialog.getByRole('button', { name: 'Сохранить точку' }).click()
    await expect(editDialog.getByRole('button', { name: 'ОК', exact: true })).toBeVisible()
    await editDialog.getByRole('button', { name: 'ОК', exact: true }).click()
    await expect(created.getByRole('button')).toHaveAccessibleName('Студия на Пресне Неактивна')
    await originalPoint.click()

    // Смена точки при несохранённом графике: «К редактированию» возвращает прежнюю точку и ввод.
    await page.locator('input[name="opens-1"]').fill('07:00')
    const selectedPoint = page
      .getByRole('list', { name: 'Список точек' })
      .getByRole('button', { pressed: true })
    const firstLocationName = 'Студия на Тверской Активна'
    await page.getByRole('button', { name: 'Студия на Пресне Неактивна', exact: true }).click()
    const switchDialog = page.getByRole('dialog', { name: 'Сохранить изменения графика?' })
    await switchDialog.getByRole('button', { name: 'К редактированию' }).click()
    await expect(selectedPoint).toHaveAccessibleName(firstLocationName)
    await expect(page.locator('input[name="opens-1"]')).toHaveValue('07:00')

    // График: воскресенье становится рабочим, неделя уходит одним запросом.
    const putHours = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().includes('/business-hours'),
    )
    await page.getByLabel('Воскресенье', { exact: true }).check()
    await page.getByRole('button', { name: 'Сохранить график' }).click()
    const request = await putHours
    expect((request.postDataJSON() as { days: unknown[] }).days).toHaveLength(7)
    await expect(page.getByText('График сохранён.')).toBeVisible()

    // Несохранённый график защищён окном: «К редактированию» остаётся, «Продолжить без сохранения» уходит.
    await page.locator('input[name="opens-1"]').fill('08:00')
    await openSettingsSection(page, 'Услуги')
    const leaveDialog = page.getByRole('dialog', { name: 'Сохранить изменения графика?' })
    await expect(leaveDialog).toContainText('несохранённые изменения недельного расписания')
    // После dirty-правки кнопка переходит из disabled в brand за 150 мс.
    // Axe проверяет всю страницу; дождёмся реального CSS-перехода в фоне окна.
    await page
      .getByTestId('settings-points-schedule')
      .locator('button[type="submit"]')
      .evaluate(async (button) => {
        await Promise.all(button.getAnimations().map((animation) => animation.finished))
      })
    await expectNoAxeViolations(page)
    await leaveDialog.getByRole('button', { name: 'К редактированию' }).click()
    await expect(leaveDialog).toHaveCount(0)
    await expect(page).toHaveURL(/\/settings\/company$/)
    await expect(page.locator('input[name="opens-1"]')).toHaveValue('08:00')
    await openSettingsSection(page, 'Услуги')
    await leaveDialog.getByRole('button', { name: 'Продолжить без сохранения' }).click()
    await expect(page).toHaveURL(/\/settings\/services$/)
    // Страница ушла вместе со слушателем: закрытие вкладки не спрашивает «Покинуть сайт?».
    const unloadPrevented = await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })
    expect(unloadPrevented).toBe(false)

    // Услуги: добавить, отключить с подтверждением, включить снова.
    await expect(page).toHaveURL(/\/settings\/services$/)
    const catalog = page.getByRole('region', { name: 'Каталог услуг', exact: true })
    await expect(catalog).toContainText('Полировка кузова')
    await page.getByRole('button', { name: 'Добавить услугу' }).click()
    const serviceDialog = page.getByRole('dialog', { name: 'Добавить услугу', exact: true })
    await serviceDialog.getByLabel('Название услуги').fill('Защитная плёнка')
    await serviceDialog.getByLabel('Цена от').fill('50 000')
    await serviceDialog.getByLabel('Цена до').fill('90 000')
    await serviceDialog.getByRole('button', { name: 'Добавить услугу' }).click()
    await expect(serviceDialog.getByText('Услуга добавлена', { exact: true })).toBeVisible()
    await serviceDialog.getByRole('button', { name: 'ОК', exact: true }).click()
    await expect(catalog).toContainText('50 000–90 000 ₽')
    await expectNoAxeViolations(page)

    const row =
      page.viewportSize()!.width < 1024
        ? page.getByRole('article', { name: 'Защитная плёнка', exact: true })
        : page.getByRole('row', { name: /Защитная плёнка/ })
    await row.getByRole('switch').click()
    await page
      .getByRole('dialog', { name: 'Отключить услугу?' })
      .getByRole('button', { name: 'Отключить' })
      .click()
    await expect(row).toContainText('Отключена')
    await row.getByRole('switch').click()
    await expect(row).toContainText('Активна')
    await page.getByRole('button', { name: /Отключённые/ }).click()
    await expect(page.getByText('В этом фильтре услуг нет.')).toBeVisible()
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

  test('онбординг: график с ошибкой не пускает дальше и объясняет причину', async ({ page }) => {
    await page.goto('/onboarding/location')
    await expectSelectedOnboardingLocation(page)
    await page.getByRole('button', { name: 'Сохранить график' }).click()
    const next = page.getByRole('button', { name: 'Сохранить и продолжить' })
    await expect(next).toBeEnabled()
    await page.getByLabel('Понедельник, начало').fill('21:00')
    await expect(page.getByText('Время окончания должно быть позже времени начала.')).toBeVisible()
    // Codex-R2 п.5: телефон называет точку (Figma phone-08), desktop и планшет — день.
    const phone = (page.viewportSize()?.width ?? 0) < 768
    await expect(page.locator('#location-step-hint')).toHaveText(
      phone
        ? 'Исправьте график: Студия на Тверской.'
        : 'Исправьте время в понедельник, чтобы продолжить.',
      { useInnerText: true },
    )
    await expect(next).toBeDisabled()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    // Копирование недоступно, пока у образца (первого рабочего дня) неверный интервал.
    const copy = page.getByRole('button', { name: 'Применить ко всем рабочим дням' })
    await expect(copy).toBeDisabled()
    // Одинаковое время для всех рабочих дней задаётся одним действием.
    await page.getByLabel('Понедельник, начало').fill('08:00')
    await page.getByLabel('Понедельник, окончание').fill('19:00')
    await copy.click()
    await expect(page.getByLabel('Суббота, начало')).toHaveValue('08:00')
    await expect(page.getByLabel('Пятница, окончание')).toHaveValue('19:00')
    await expect(next).toBeEnabled()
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
      await page.locator('summary').filter({ hasText: 'Как подключить Telegram' }).click()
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
    await page.goto('/onboarding/channel')
    await page.getByRole('button', { name: 'Подключу позже' }).click()
    await expect(page).toHaveURL(/\/radar$/)
    const banner = page.getByRole('status').filter({ hasText: 'Настройка не завершена' })
    await expect(banner).toContainText('Следующий шаг — источник сообщений.')
    await banner.getByRole('link', { name: 'Продолжить настройку' }).click()
    await expect(page).toHaveURL(/\/onboarding\/channel$/)
    await expect(
      page.getByRole('heading', { name: 'Источник сообщений', exact: true }),
    ).toBeVisible()
  })

  test('US-M02-04: прервали на шаге 3 → Radar с баннером → «Продолжить настройку» ведёт на шаг 3', async ({
    page,
  }) => {
    // Пройдены «Компания» и «Тариф»: точки ещё нет.
    await page.route('**/api/v1/organization/onboarding', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          complete: false,
          nextStep: 'LOCATION',
          steps: [
            { key: 'ORGANIZATION', required: true, done: true },
            { key: 'TARIFF', required: true, done: true },
            { key: 'LOCATION', required: true, done: false },
            { key: 'SERVICES', required: true, done: false },
            { key: 'CHANNEL', required: true, done: false },
            { key: 'TELEGRAM_LINK', required: false, done: false },
          ],
          facts: {
            activeLocations: 0,
            locationsWithSchedule: 0,
            activeServices: 0,
            connections: 0,
            liveConnections: 0,
            telegramLinked: false,
          },
          computedAt: '2026-10-23T12:40:00Z',
        }),
      }),
    )
    await page.goto('/radar')
    const banner = page.getByRole('status').filter({ hasText: 'Настройка не завершена' })
    await expect(banner).toContainText('Следующий шаг — точка и график.')
    await banner.getByRole('link', { name: 'Продолжить настройку' }).click()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    await expect(page.getByText('Шаг 3 из 5')).toBeVisible()
    // Созданная организация не потерялась: шаг «Компания» остаётся пройденным.
    if ((page.viewportSize()?.width ?? 1280) < 768)
      await page.getByRole('button', { name: 'Все шаги', exact: true }).click()
    await expect(page.getByText('Компания выполнено', { exact: true })).toBeVisible()
    await expect(page.getByText('Тариф выполнено', { exact: true })).toBeVisible()
  })

  test('Radar без источника не успокаивает, а ведёт к подключению', async ({ page }) => {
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

  test('интеграции: только Telegram, проверка связи и отключение', async ({ page }) => {
    await selectStartTariff(page)
    await page.goto('/integrations')
    await expect(page.getByRole('heading', { name: 'Интеграции' })).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'Выбор первого источника', exact: true }),
    ).toBeVisible()
    await expectNoAxeViolations(page)

    // Telegram: токен проверяется по формату и уходит один раз.
    await page.getByRole('button', { name: 'Подключить Telegram' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Подключить Telegram' })
    await dialog.getByLabel('Название подключения').fill('Telegram · переписка клиентов')
    await dialog.getByLabel('Токен бота').fill('not-a-token')
    await dialog.getByRole('button', { name: 'Подключить' }).click()
    await expect(dialog.getByText('Токен бота имеет вид')).toBeVisible()
    // Отправка клавишей с клавиатуры страницы: форма исчезает сразу после
    // отправки, а действия Playwright над элементом (click, press) повторяются
    // при его исчезновении и могут зависнуть или отправить форму дважды.
    await dialog.getByLabel('Токен бота').fill('123456789:AAHf1234567890abcdefghijklmnop')
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('Подключение создано')).toBeVisible()
    await expect(dialog.getByTestId('webhook-instructions')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Готово' }).click()
    const list = page.getByRole('list', { name: 'Подключения' })
    // Карточки — прямые элементы списка: внутри есть вложенный список возможностей.
    const cards = list.locator(':scope > li')
    await expect(cards).toHaveCount(1)
    await expect(list).toContainText('Telegram · переписка клиентов')
    await expect(list).toContainText('Активно')

    // Повторное открытие даёт чистую форму Telegram без других способов подключения.
    await page.getByRole('button', { name: 'Подключить Telegram' }).click()
    await expect(dialog.getByLabel('Токен бота')).toHaveValue('')
    await expect(dialog.getByLabel('Источник', { exact: true })).toHaveCount(0)
    await expect(dialog).not.toContainText(/webhook|CRM|Для разработчика/i)
    await dialog.getByLabel('Название подключения').fill('Telegram · вторая точка')
    await dialog.getByLabel('Токен бота').fill('987654321:AAHf1234567890abcdefghijklmnop')
    await expectNoAxeViolations(page)
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('Подключение создано')).toBeVisible()
    await dialog.getByRole('button', { name: 'Готово' }).click()
    await expect(cards).toHaveCount(2)

    // Проверка связи опрашивает Telegram.
    const telegramCard = list
      .getByRole('listitem')
      .filter({ hasText: 'Telegram · переписка клиентов' })
    await telegramCard.getByRole('button', { name: 'Проверить связь' }).click()
    await expect(telegramCard.getByRole('status')).toContainText('Регистрация подтверждена')
    await page.reload()
    await expect(list).not.toContainText(/webhook|CRM|Для разработчика/i)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await expectNoAxeViolations(page)

    // Отключение с подтверждением: карточка остаётся как отключённая.
    const secondCard = cards.filter({ hasText: 'Telegram · вторая точка' })
    await secondCard.getByRole('button', { name: 'Отключить' }).click()
    const confirm = page.getByRole('dialog', { name: 'Отключить источник?' })
    await expect(confirm).toContainText('Telegram · вторая точка')
    await expect(confirm).toContainText('Сохранённые диалоги и риски останутся доступны')
    await confirm.getByRole('button', { name: 'Отключить' }).click()
    await expect(secondCard).toContainText('Отключено')
    await expect(secondCard.getByRole('button', { name: 'Отключить' })).toHaveCount(0)

    // Отключён только второй источник; первый ACTIVE по-прежнему закрывает CHANNEL.
    await page.goto('/onboarding/channel')
    await expect(
      page.getByRole('heading', { name: 'Источник сообщений', exact: true }),
    ).toBeVisible()
    await selectTelegramSource(page)
    await expect(
      page.getByRole('heading', { name: 'Telegram · переписка клиентов', exact: true }),
    ).toBeVisible()
    await expect(page.getByText('Подключено', { exact: true })).toBeVisible()
    await expect(page.locator('.source-quota')).toContainText('1 из 2')
    await expect(page.getByRole('button', { name: 'Перейти в Radar', exact: true })).toBeVisible()
  })

  test('уведомления: личная привязка Telegram и настройки по типам рисков', async ({ page }) => {
    await page.goto('/settings/notifications')
    await expect(page.getByRole('heading', { name: 'Уведомления', exact: true })).toBeVisible()
    await expectSettingsSection(page, 'Уведомления')
    const telegram = page.getByRole('region', { name: 'Куда приходят уведомления' })
    await expect(telegram).toContainText('Не подключён')
    const rows = page.getByRole('table', { name: 'Настройки по типам рисков' }).locator('tbody tr')
    await expect(rows).toHaveCount(6)
    await expectNoAxeViolations(page)
    const edit = () =>
      rows
        .filter({ hasText: 'Обещание не выполнено' })
        .getByRole('button', { name: 'Изменить: Обещание не выполнено', exact: true })
        .click()
    await edit()
    let editor = page.getByRole('dialog', { name: 'Настроить уведомления', exact: true })
    await editor.getByLabel('Личные уведомления в Telegram', { exact: true }).check()
    await expect(editor.getByRole('status')).toContainText('Telegram не подключён')
    await editor.getByRole('button', { name: 'Отмена', exact: true }).click()
    await page
      .getByRole('dialog', { name: 'Закрыть без сохранения?' })
      .getByRole('button', { name: 'Не сохранять', exact: true })
      .click()
    await telegram.getByRole('button', { name: 'Подключить Telegram', exact: true }).click()
    const linking = page.getByRole('dialog', { name: 'Личные уведомления в Telegram', exact: true })
    const open = linking.getByRole('link', { name: 'Открыть бота', exact: true })
    await expect(open).toHaveAttribute(
      'href',
      'https://t.me/lidradar_e2e_bot?start=e2e-one-time-token',
    )
    await expect(open).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(open).toHaveAttribute('target', '_blank')
    await expect(linking).toContainText('Ссылка действует до')
    await linking.getByRole('button', { name: 'Проверить привязку', exact: true }).click()
    await expect(linking.getByRole('status')).toContainText('Привязка ещё не завершена')
    confirmTelegramLink(page)
    await expect(telegram).toContainText('Подключён', { timeout: 15000 })
    await expect(linking).toHaveCount(0)
    await edit()
    editor = page.getByRole('dialog', { name: 'Настроить уведомления', exact: true })
    await editor.getByLabel('Личные уведомления в Telegram', { exact: true }).check()
    await expect(editor.getByText(/Telegram не подключён/)).toHaveCount(0)
    await editor.getByLabel('Как уведомлять', { exact: true }).selectOption('DIGEST')
    await editor.getByLabel('Время сводки', { exact: true }).fill('10:30')
    await editor.getByLabel('Не беспокоить в тихие часы', { exact: true }).check()
    await editor.getByLabel('С', { exact: true }).fill('22:00')
    await editor.getByLabel('До', { exact: true }).fill('07:00')
    await expect(editor).toContainText('22:00–07:00, через полночь')
    const put = page.waitForRequest(
      (request) =>
        request.method() === 'PUT' &&
        request.url().includes('/notifications/preferences/PROMISE_NOT_FULFILLED'),
    )
    await editor.getByRole('button', { name: 'Сохранить', exact: true }).click()
    expect((await put).postDataJSON()).toEqual({
      minimumSeverity: 'MEDIUM',
      deliveryMode: 'DIGEST',
      inAppEnabled: true,
      telegramEnabled: true,
      quietHoursEnabled: true,
      quietHoursStart: '22:00',
      quietHoursEnd: '07:00',
      digestTime: '10:30',
    })
    await expect(editor).toContainText('Настройка сохранена')
    await expect(editor).toContainText('Настроено вами')
    await expectNoAxeViolations(page)
    await editor.getByRole('button', { name: 'Вернуть по умолчанию', exact: true }).click()
    const reset = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        response.url().includes('/notifications/preferences/PROMISE_NOT_FULFILLED'),
    )
    await page
      .getByRole('dialog', { name: 'Вернуть по умолчанию?', exact: true })
      .getByRole('button', { name: 'Вернуть', exact: true })
      .click()
    expect((await reset).status()).toBe(204)
    await expect(editor).toContainText('По умолчанию')
    await expect(
      editor.getByRole('button', { name: 'Вернуть по умолчанию', exact: true }),
    ).toHaveCount(0)
    await editor.getByRole('button', { name: 'Отмена', exact: true }).click()
    await telegram.getByRole('button', { name: 'Управлять', exact: true }).click()
    const unlink = page.getByRole('dialog', { name: 'Отключить Telegram?', exact: true })
    await expect(unlink).toContainText('Источник переписки организации это не затрагивает')
    await unlink.getByRole('button', { name: 'Отключить', exact: true }).click()
    await expect(telegram).toContainText('Не подключён')
    await page.goto('/integrations')
    const personalNotifications = page.getByRole('region', {
      name: 'Личные уведомления в Telegram',
      exact: true,
    })
    await expect(personalNotifications).toBeVisible()
    await expect(personalNotifications).toContainText('Не подключены')
    await expect(
      personalNotifications.getByRole('button', {
        name: 'Подключить уведомления в Telegram',
        exact: true,
      }),
    ).toBeVisible()
  })

  test('команда: участники, код приглашения, роли и отзыв доступа', async ({ page }) => {
    await page.goto('/settings/team')
    await expect(page.getByRole('heading', { name: 'Команда и доступ', exact: true })).toBeVisible()
    const active = page.getByRole('region', { name: 'Участники с доступом' }),
      revoked = page.getByRole('region', { name: 'Без доступа' })
    const rows = active.getByRole('listitem')
    await expect(rows).toHaveCount(2)
    const me = rows.filter({ hasText: 'Мария Владелец' })
    await expect(me).toContainText('Вы')
    await expect(me.getByRole('button')).toHaveCount(0)
    await expect(active.locator('ul[aria-label="Участники компании"] + p')).toContainText(
      'Вы — единственный владелец',
    )
    const former = revoked.getByRole('listitem').filter({ hasText: 'Пётр Бывший-Длиннофамильный' })
    await expect(former).toContainText('Отозван')
    await expect(former.getByRole('button')).toHaveCount(0)
    await expect(page.getByText('Ожидающих приглашений нет')).toBeVisible()
    await expectNoAxeViolations(page)
    await page.getByRole('button', { name: 'Пригласить участника', exact: true }).click()
    const invite = page.getByRole('dialog').filter({ visible: true })
    await expect(invite).toHaveAccessibleName('Пригласить участника')
    await invite.getByLabel('Заметка · необязательно').fill('Для Ивана из второй студии')
    await invite.getByRole('button', { name: 'Создать приглашение', exact: true }).click()
    await expect(invite.getByTestId('invitation-code')).toHaveText(INVITATION_CODE)
    await expect(invite).toContainText('один раз')
    await expectNoAxeViolations(page)
    await invite.getByRole('button', { name: 'Готово', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Приглашение создано' })).toBeVisible()
    const invitations = page.getByRole('list', { name: 'Приглашения' })
    await expect(invitations.getByRole('listitem')).toHaveCount(1)
    await expect(invitations).toContainText('Ожидает')
    await expect(invitations).toContainText('Для Ивана из второй студии')
    await expect(page.getByText(INVITATION_CODE)).toHaveCount(0)
    const anna = rows.filter({ hasText: 'Анна Смирнова' })
    await anna.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true }).click()
    const role = page.getByRole('dialog', { name: 'Изменить доступ', exact: true })
    await expect(role).toContainText('manager@example.test')
    await role.locator('input[value=OWNER]').check()
    await role.getByRole('button', { name: 'Сохранить роль', exact: true }).click()
    await expect(role).toContainText('Роль изменена')
    await role.getByRole('button', { name: 'Готово', exact: true }).click()
    await expect(
      page.getByRole('status').filter({ hasText: 'Роль изменена: Анна Смирнова' }),
    ).toBeVisible()
    await expect(anna).toContainText('Владелец')
    await expect(
      me.getByRole('button', { name: 'Изменить доступ: Мария Владелец', exact: true }),
    ).toBeVisible()
    await anna.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true }).click()
    await role.locator('input[value=MANAGER]').check()
    failNextMemberCommand(page, 'LAST_OWNER')
    await role.getByRole('button', { name: 'Сохранить роль', exact: true }).click()
    await expect(role.getByRole('alert')).toContainText('Последний владелец')
    await role.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(anna).toContainText('Владелец')
    await anna.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true }).click()
    await role.getByRole('button', { name: 'Отозвать доступ...', exact: true }).click()
    const revoke = page.getByRole('dialog', { name: 'Отозвать доступ?', exact: true })
    await expect(revoke).toContainText('manager@example.test')
    await revoke.getByRole('button', { name: 'Отозвать доступ', exact: true }).click()
    const disabledAnna = revoked.getByRole('listitem').filter({ hasText: 'Анна Смирнова' })
    await expect(disabledAnna).toContainText('Отозван')
    await expect(disabledAnna.getByRole('button')).toHaveCount(0)
    await expect(me.getByRole('button')).toHaveCount(0)
    await invitations.getByRole('button', { name: 'Отозвать приглашение:', exact: false }).click()
    const revokeInvite = page.getByRole('dialog', { name: 'Отозвать приглашение?', exact: true })
    await revokeInvite.getByRole('button', { name: 'Отозвать приглашение', exact: true }).click()
    await expect(invitations).toContainText('Отозвано')
    await expect(invitations.getByRole('button')).toHaveCount(0)
    await expectNoAxeViolations(page)
  })

  test('команда: адаптивные действия и статусы, на телефоне без прокрутки', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/settings/team')
    const active = page.getByRole('region', { name: 'Участники с доступом' })
    const anna = active.getByRole('listitem').filter({ hasText: 'Анна Смирнова' })
    const action = anna.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true })
    await expect(action).toBeVisible()
    await expect(async () => {
      const [status, button] = await Promise.all([
        anna.getByText('Активен', { exact: true }).boundingBox(),
        action.boundingBox(),
      ])
      expect(status).not.toBeNull()
      expect(button).not.toBeNull()
      expect(
        Math.abs(status!.y + status!.height / 2 - button!.y - button!.height / 2),
      ).toBeLessThanOrEqual(2)
    }).toPass()
    await page.setViewportSize({ width: 375, height: 800 })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true)
    const box = await action.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(375)
    await action.click()
    const role = page.getByRole('dialog', { name: 'Изменить доступ', exact: true })
    await role.getByRole('button', { name: 'Отозвать доступ...', exact: true }).click()
    const revoke = page.getByRole('dialog', { name: 'Отозвать доступ?', exact: true })
    await revoke.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(action).toBeFocused()
    await expectNoAxeViolations(page)
  })

  test('аналитика: окно дат, сводка, точность и оплаты за один период', async ({ page }) => {
    await keepEventStreamOpen(page)
    await page.goto('/analytics')
    await expect(page.getByRole('heading', { name: 'Аналитика', exact: true })).toBeVisible()
    await expect(page.getByTestId('analytics-period')).toContainText('Europe/Moscow')
    await expect(page.getByTestId('analytics-period')).toContainText('30 дн.')
    const cards = page.getByRole('list', { name: 'Показатели рисков' }).getByRole('listitem')
    await expect(cards).toHaveCount(4)
    for (const [label, value] of [
      ['Найдено', '24'],
      ['С действием', '18'],
      ['Закрыто', '11'],
      ['Ложных', '2'],
    ] as const) {
      const card = cards.filter({ has: page.getByText(label, { exact: true }) })
      await expect(card).toHaveCount(1)
      await expect(card.locator('.metric-value')).toHaveText(value)
    }
    const unknownAttribution = page
      .locator('.attribution-row')
      .filter({ hasText: 'Связь не определена' })
    await expect(unknownAttribution.getByTestId('attribution-amount')).toHaveText('0 ₽')
    await expect(unknownAttribution).toContainText('0 оплат')
    await expect(page.getByTestId('recovered-total')).toHaveText('43 000 ₽')
    await expect(page.getByRole('tabpanel')).toContainText('2 оплаты после работы с риском')
    await expect(page.locator('[data-day-index]')).toHaveCount(30)
    await page.getByRole('button', { name: 'Данные по дням', exact: true }).click()
    const daily = page.getByRole('dialog', { name: 'Данные по дням', exact: true })
    await expect(daily.locator('tbody tr')).toHaveCount(30)
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: 'Риски и качество', exact: true }).click()
    const precisionRows = page
      .getByRole('list', { name: 'Точность сигналов по типам' })
      .getByRole('listitem')
    await expect(precisionRows).toHaveCount(6)
    await expect(precisionRows.filter({ hasText: 'Нет ответа клиенту' })).toContainText('80 %')
    const booking = precisionRows.filter({ hasText: 'Запись не подтверждена' })
    await expect(booking).toContainText('Недостаточно данных')
    await expect(booking).toContainText('Нет вердиктов')
    await expect(precisionRows.filter({ hasText: 'Обещание не выполнено' })).toContainText(
      'низкое покрытие',
    )
    await page.getByRole('tab', { name: 'Оплаты', exact: true }).click()
    const payments = page.locator('[data-payment-id]')
    await expect(payments).toHaveCount(1)
    await expect(payments.first().getByRole('link', { name: /^Открыть риск/ })).toHaveAttribute(
      'href',
      new RegExp(`/risks/${RISK_ID}\\?returnTo=`),
    )
    const secondPage = page.waitForResponse(
      (response) =>
        response.url().includes('/api/v1/analytics/payments') &&
        response.url().includes('cursor=page-2'),
    )
    await page.getByRole('button', { name: 'Показать ещё' }).click()
    await secondPage
    await expect(payments).toHaveCount(2)
    await expect(payments.nth(1)).toContainText('Ольга Кузнецова')
    await expect(page.getByRole('button', { name: 'Показать ещё' })).toHaveCount(0)
    await expectNoAxeViolations(page)
    await page
      .getByRole('form', { name: 'Период аналитики' })
      .getByRole('button', { name: /2026/ })
      .click()
    const period = page.getByRole('dialog', { name: 'Период аналитики', exact: true })
    await period.getByLabel('Начало периода').fill('2026-09-30')
    await period.getByLabel('Конец периода').fill('2026-09-01')
    await period.getByRole('button', { name: 'Применить' }).click()
    await expect(period.getByRole('alert')).toContainText('Дата начала позже даты окончания')
    await expect(page).not.toHaveURL(/from=2026-09-30/)
    await period.getByRole('button', { name: 'Отменить' }).click()
    await page.getByRole('button', { name: '7 дней', exact: true }).click()
    await expect(page).toHaveURL(/from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/)
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await expect(page.locator('[data-day-index]')).toHaveCount(7)
    await expect(page.getByTestId('analytics-period')).toContainText('7 дн.')
  })

  test('данные и согласие: выдача, повтор и отзыв с честным текстом', async ({ page }) => {
    // This command flow models a healthy stream; explicit reconnect/held-GET cases are separate.
    await keepEventStreamOpen(page)
    await page.goto('/settings/privacy')
    await expect(page.getByRole('heading', { name: 'Данные и конфиденциальность' })).toBeVisible()
    await expectSettingsSection(page, 'Данные')
    const card = page.getByRole('region', { name: 'Обучение моделей' })
    await expect(card).toContainText('Не дано')
    await expect(card).toContainText('Согласие ещё не выдавалось.')
    await expectNoAxeViolations(page)

    // Выдача с подтверждением: аудит показывает время и автора.
    await card.getByRole('button', { name: 'Дать согласие' }).click()
    const grant = page.getByRole('dialog', { name: 'Дать согласие на использование данных?' })
    await expect(grant).toContainText('Согласие можно отозвать в любое время.')
    await grant.getByRole('button', { name: 'Дать согласие' }).click()
    await expect(card).toContainText('Действует')
    await expect(page.getByRole('status').filter({ hasText: 'Согласие выдано' })).toBeVisible()
    await expect(card.getByTestId('consent-audit')).toContainText('Вы')
    await expect(card.getByRole('button', { name: 'Дать согласие' })).toHaveCount(0)

    // Отзыв: текст не обещает удаления истории, запись остаётся с датой отзыва.
    await card.getByRole('button', { name: 'Отозвать согласие' }).click()
    const revoke = page.getByRole('dialog', { name: 'Отозвать согласие?' })
    await expect(revoke).toContainText('История выдачи и отзыва согласия сохранится.')
    await revoke.getByRole('button', { name: 'Отозвать' }).click()
    await expect(card).toContainText('Не дано')
    await expect(card.getByTestId('consent-audit')).toContainText('Отозвано')
    await expect(card.getByRole('button', { name: 'Дать согласие' })).toBeVisible()
    await expectNoAxeViolations(page)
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
    await expect(page.getByText('Риск закрыт: история доступна только для чтения.')).toBeVisible()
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
    // На десктопе «Выйти» — в шапке Radar; на телефоне — на странице аккаунта (оболочка C).
    const logout = page.getByRole('button', { name: 'Выйти' })
    if (!(await logout.isVisible())) {
      await page
        .getByRole('link', { name: /^Аккаунт/ })
        .filter({ visible: true })
        .click()
      await expect(page).toHaveURL(/\/account$/)
    }
    await page.getByRole('button', { name: 'Выйти' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(loginHeading(page)).toBeVisible()
  })
})

test.describe('менеджер организации', () => {
  test.beforeEach(async ({ page }) => mockOwner(page, { role: 'MANAGER' }))

  test('настройки открываются на личных уведомлениях без разделов владельца', async ({ page }) => {
    await page.goto('/settings')
    await expect(page).toHaveURL(/\/settings\/notifications$/)
    const selector = page.locator('button#settings-section')
    if (await selector.isVisible()) {
      await selector.click()
      const menu = page.getByRole('dialog', { name: 'Разделы настроек' })
      await expect(menu.getByRole('link')).toHaveText(['Уведомления', 'Данные'])
      await menu.getByRole('button', { name: 'Закрыть', exact: true }).click()
    } else {
      await expect(
        page.getByRole('navigation', { name: 'Разделы настроек' }).getByRole('link'),
      ).toHaveText(['Уведомления', 'Данные'])
    }
    await expect(page.locator('a[href^="/account"]')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Куда приходят уведомления' })).toBeVisible()
    await expect(
      page.getByRole('table', { name: 'Настройки по типам рисков' }).locator('tbody tr'),
    ).toHaveCount(6)
    await expectNoAxeViolations(page)
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      const sections = page.getByRole('navigation', { name: 'Разделы' })
      await expect(page.getByRole('link', { name: 'Настройки', exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      )
      await expect(sections.getByRole('link', { name: 'Интеграции' })).toHaveCount(0)
    }
    // Согласие менеджер читает, но не меняет.
    await openSettingsSection(page, 'Данные')
    await expect(page).toHaveURL(/\/settings\/privacy$/)
    await expect(page.getByText('Не дано')).toBeVisible()
    await expect(page.getByTestId('consent-readonly')).toContainText('может владелец')
    await expect(page.getByRole('button', { name: 'Дать согласие' })).toHaveCount(0)

    // Прямой переход в разделы владельца показывает отказ, а не пустой экран.
    await page.goto('/settings/company')
    await expect(page.getByText('Раздел недоступен')).toBeVisible()
    await page.goto('/analytics')
    await expect(page.getByText('Раздел недоступен')).toBeVisible()
  })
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
    // Оболочка C не добавляет новых входов: администрирование — прежним путём через «Аккаунт».
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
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

  test('сводка: суммы выровнены при разной длине подписей, заголовок не сливается с пояснением', async ({
    page,
  }) => {
    await page.route('**/api/v1/radar**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          openRisks: 12,
          criticalRisks: 3,
          potentialRevenue: '281000.00',
          confirmedRecoveredRevenue: '74000.00',
          opportunitiesAtRisk: 12,
          opportunitiesWithUnknownAmount: 2,
        }),
      }),
    )
    for (const width of [320, 344, 360, 375, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/radar')
      const summary = page.getByRole('region', { name: 'Сводка', exact: true })
      await expect(summary.getByText('За всё время', { exact: true })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const values = summary.getByRole('listitem').locator('p:nth-child(2)')
      const potential = (await values.nth(1).boundingBox())!
      const recovered = (await values.nth(2).boundingBox())!
      expect(Math.abs(potential.y - recovered.y)).toBeLessThanOrEqual(1)
      for (const value of [values.nth(1), values.nth(2)]) {
        const geometry = await value.evaluate((element) => {
          const column = element.closest('li')!.getBoundingClientRect()
          const range = document.createRange()
          // Только видимое число, не отдельный маркер неизвестной суммы или sr-only пояснение.
          range.selectNode(element.firstChild!)
          return {
            column: { left: column.left, right: column.right },
            text: [...range.getClientRects()].map((rect) => ({
              left: rect.left,
              right: rect.right,
            })),
          }
        })
        for (const rect of geometry.text) {
          expect(rect.left).toBeGreaterThanOrEqual(geometry.column.left)
          expect(rect.right).toBeLessThanOrEqual(geometry.column.right)
        }
      }
      if (width === 1440) {
        // D4 approved3066:65419–65422: quiet metric frame112, py12/gap4/22+34+22 tracks.
        expect((await summary.getByRole('list').boundingBox())!.height).toBe(112)
      }
      if (width >= 768) {
        const title = (await page
          .getByRole('heading', { name: 'Radar', exact: true })
          .boundingBox())!
        const subtitle = (await page
          .getByText('Риски в переписке, которым нужно ваше внимание', { exact: true })
          .boundingBox())!
        expect(subtitle.y).toBeGreaterThanOrEqual(title.y + title.height)
      }
    }
  })

  test('desktop: разделы и рабочее пространство в колонке, аккаунт и выход — в шапке', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    const aside = page.locator('aside')
    const sections = aside.getByRole('navigation', { name: 'Разделы' })
    await expect(sections.getByRole('link')).toHaveText([
      'Radar',
      'Диалоги',
      'Аналитика',
      'Интеграции',
    ])
    await expect(sections.getByRole('link', { name: 'Radar' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // Профиль, роль, настройки и выход из колонки убраны: они в шапке (Figma 27:2766).
    for (const name of ['Настройки', 'Аккаунт', 'Выйти', 'Администрирование']) {
      await expect(aside.getByRole('link', { name })).toHaveCount(0)
      await expect(aside.getByRole('button', { name })).toHaveCount(0)
    }
    await expect(aside.getByText('Владелец', { exact: true })).toHaveCount(0)
    // Рабочее пространство закреплено внизу с отступом 24 px.
    const workspace = aside.getByText('Рабочее пространство', { exact: true })
    await expect(aside.getByText('Студия «Блик»')).toBeVisible()
    const bottom = await workspace.evaluate((element) => {
      const block = element.closest('aside > div')!.getBoundingClientRect()
      return window.innerHeight - block.bottom
    })
    // D4: 21px outer inset + 1px border + 24px inner padding.
    expect(bottom).toBe(46)

    const main = page.getByRole('main')
    // Контекст — один раз, в шапке оболочки; дата — в поясе организации.
    const context = main.getByText(/Студия «Блик»\s+\/\s+Все точки/)
    await expect(context).toHaveCount(1)
    await expect(context.locator('..').getByText(/\d{4} · \d{2}:\d{2} МСК/)).toBeVisible()
    await expect(main.getByTitle('Мария Владелец', { exact: true })).toBeVisible()
    const settings = main.getByRole('link', { name: 'Настройки' }).filter({ visible: true })
    await expect(settings).toHaveAttribute('title', 'Настройки')
    for (const target of [
      settings,
      main.getByRole('link', { name: /^Аккаунт/ }).filter({ visible: true }),
    ]) {
      const box = (await target.boundingBox())!
      expect(box.height).toBe(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }
    const logout = main.getByRole('button', { name: 'Выйти' }).filter({ visible: true })
    expect((await logout.boundingBox())!.height).toBe(44)
    await expect(page.getByRole('button', { name: 'Выйти' }).filter({ visible: true })).toHaveCount(
      1,
    )
    await expect(page.getByRole('button', { name: 'Меню' })).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    // Деталь риска: та же оболочка, Radar остаётся выбранным, «К рискам» и обновление на месте.
    await page
      .getByRole('link', { name: /Разобрать риск: Дмитрий Соколов/ })
      .first()
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Нет ответа клиенту' })).toBeVisible()
    await expect(sections.getByRole('link', { name: 'Radar' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(
      main.getByRole('button', { name: 'Выйти' }).filter({ visible: true }),
    ).toBeVisible()
    await expect(main.getByRole('link', { name: 'К рискам' })).toBeVisible()
    await expect(main.getByRole('button', { name: 'Обновить' })).toBeVisible()
    await expectNoAxeViolations(page)

    await main.getByRole('link', { name: 'Настройки' }).filter({ visible: true }).click()
    await expect(page).toHaveURL(/\/settings/)
  })

  test('планшет Radar D4: sidebar224, профиль и контекст, представление списка', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 834, height: 1194 })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    const aside = page.locator('aside')
    const box = (await aside.boundingBox())!
    expect(box.width).toBe(224)
    expect(box.y).toBe(21)
    expect(box.height).toBe(1194 - 42)
    const nav = aside.getByRole('navigation', { name: 'Разделы', exact: true })
    await expect(nav.getByRole('link')).toHaveCount(4)
    await expect(nav.getByRole('link', { name: 'Radar', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const main = page.getByRole('main')
    await expect(main.getByTitle('Мария Владелец', { exact: true })).toBeVisible()
    await expect(
      main.getByRole('link', { name: /^Аккаунт/ }).filter({ visible: true }),
    ).toBeVisible()
    await expect(
      main.getByRole('link', { name: 'Настройки', exact: true }).filter({ visible: true }),
    ).toBeVisible()
    await expect(
      main.getByRole('button', { name: 'Выйти', exact: true }).filter({ visible: true }),
    ).toHaveCount(1)
    await expect(main.getByText(/Студия «Блик»\s+\/\s+Все точки/)).toBeVisible()
    await expect(page.getByRole('group', { name: 'Представление' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Меню', exact: true })).toHaveCount(0)
    await expectNoAxeViolations(page)
    await nav.getByRole('link', { name: 'Диалоги', exact: true }).click()
    await expectWorkspaceURL(page, '/conversations')
  })

  test('телефон D4: бренд и меню в appbar, аккаунт в footer, inline фильтры', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/radar')
    await expect(page.getByRole('heading', { name: 'Radar' })).toBeVisible()
    const appBar = page.locator('header.package-appbar')
    await expect(appBar.getByText('LidRadar', { exact: true })).toBeVisible()
    const menu = page.getByRole('button', { name: 'Меню', exact: true })
    expect((await menu.boundingBox())!.height).toBe(44)
    const footer = page.locator('footer.package-profile')
    await footer.scrollIntoViewIfNeeded()
    await expect(footer.getByText('Мария Владелец', { exact: true })).toBeVisible()
    const account = footer.getByRole('link', { name: /^Аккаунт/ })
    await expect(account).toHaveAttribute('href', '/account')
    const accountBox = (await account.boundingBox())!
    expect(accountBox.height).toBeGreaterThanOrEqual(44)
    expect(accountBox.width).toBeGreaterThanOrEqual(44)
    const settings = footer.getByRole('link', { name: 'Настройки', exact: true })
    const settingsBox = (await settings.boundingBox())!
    expect([settingsBox.width, settingsBox.height]).toEqual([44, 44])
    await expect(footer.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Представление' })).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Важность', exact: true })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Тип риска', exact: true })).toBeVisible()
    await expect(
      page.getByRole('group', { name: 'Статус рисков' }).getByRole('button', { name: 'Новые' }),
    ).toBeVisible()
    expect(
      await riskCards(page).evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-risk-id')),
      ),
    ).toEqual([RISK_ID, '01990000-0000-7000-8000-000000000302'])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await account.click()
    await expectWorkspaceURL(page, '/account')
  })

  test('сохранённое представление «Список» переживает телефонную ширину', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/radar')
    await page.getByRole('button', { name: 'Список' }).click()
    await expect(page.getByRole('button', { name: 'Список' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('group', { name: 'Представление' })).toHaveCount(0)
    const card = page.getByRole('link', { name: /Разобрать риск: Дмитрий Соколов/ }).first()
    await expect(card).toBeVisible()
    await page.reload()
    await expect(card).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('lidradar.radar.view'))).toBe('list')
    await page.setViewportSize({ width: 834, height: 1194 })
    await expect(page.getByRole('button', { name: 'Список' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  test('320 px: меню не шире окна, крестик и рабочее пространство доступны', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(`/risks/${RISK_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Нет ответа клиенту' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Меню' }).click()
    const menu = page.getByRole('dialog', { name: 'Меню' })
    const box = (await menu.boundingBox())!
    expect(box.x).toBe(0)
    expect(box.width).toBeLessThanOrEqual(320)
    const close = menu.getByRole('button', { name: 'Закрыть' })
    await expect(close).toBeInViewport()
    await menu.getByText('Рабочее пространство', { exact: true }).scrollIntoViewIfNeeded()
    await expect(menu.getByText('Рабочее пространство', { exact: true })).toBeInViewport()
    await close.click()
    await expect(menu).toBeHidden()
  })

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
  for (const width of [1440, 834, 390]) {
    test(`D4 два одноимённых клиента: ID, возврат, поиск и scroll ${role} ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width,
        height: width === 834 ? 1194 : width === 390 ? 844 : 700,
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
        if (
          ['POST', 'PATCH', 'DELETE'].includes(request.method()) &&
          /\/risks\//.test(request.url())
        )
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
}
