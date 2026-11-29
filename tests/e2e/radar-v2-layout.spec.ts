import { expect, test, type Page } from '@playwright/test'
import {
  mockOwner,
  keepEventStreamOpen,
  RISK_ID,
  CONVERSATION_ID,
  OPPORTUNITY_ID,
} from './fixtures/api'
// Plain local API data keeps the Node test config independent of app aliases.
const riskDetailFixture = {
  risk: {
    id: 'risk-1',
    opportunityId: 'opp-1',
    locationId: 'loc-1',
    type: 'NO_RESPONSE',
    severity: 'HIGH',
    status: 'OPEN',
    source: 'MANUAL',
    policyVersion: 'frontend-fixture/v1',
    triggerMessageId: 'msg-1',
    reasonCode: 'NO_RESPONSE_THRESHOLD_EXCEEDED',
    reason: 'Бизнес не ответил клиенту в течение 60 рабочих минут',
    detectedAt: '2026-09-18T10:00:00Z',
    dueAt: '2026-09-18T09:00:00Z',
    updatedAt: '2026-09-18T10:00:00Z',
  },
  opportunity: {
    id: 'opp-1',
    stage: 'NEW',
    locationId: 'loc-1',
    serviceId: 'svc-1',
    potentialRevenue: '5000.00',
    currency: 'RUB',
  },
  conversation: {
    id: 'conv-1',
    contactId: 'contact-1',
    lastMessage: {
      id: 'msg-1',
      direction: 'INCOMING',
      type: 'TEXT',
      preview: 'Нужна полировка',
      sentAt: '2026-09-18T09:00:00Z',
    },
  },
  contact: { id: 'contact-1', displayName: 'Ирина' },
  service: { id: 'svc-1', name: 'Полировка', active: true },
  channel: {
    connectionId: 'conn-1',
    provider: 'CONNECTED_BUSINESS_BOT',
    name: 'Telegram',
    status: 'ACTIVE',
  },
  externalLink: { url: 'tg://user?id=123', kind: 'TELEGRAM_USER', unavailableReason: null },
  recommendation: { id: 'rec-1', text: 'Ответить клиенту сейчас.' },
  actions: [{ id: 'act-1', type: 'CALL', createdAt: '2026-09-18T10:05:00Z' }],
  outcome: { id: 'out-1', type: 'THINKING', createdAt: '2026-09-18T10:10:00Z' },
  revenue: null,
}

const secondRisk = RISK_ID.slice(0, -1) + '2'
const secondConversation = CONVERSATION_ID.slice(0, -1) + '2'
const reason = 'Клиент спросил о цене и времени визита. Ответа нет больше 60 рабочих минут.'

/** Local read fixtures: same-name identities are distinct; no shared fixture/API edits. */
async function arrange(page: Page, role: 'OWNER' | 'MANAGER') {
  await mockOwner(page, { role })
  await keepEventStreamOpen(page)
  const details = ['Центр', 'Север'].map((place, index) => ({
    ...riskDetailFixture,
    risk: {
      ...riskDetailFixture.risk,
      id: index ? secondRisk : RISK_ID,
      status: 'OPEN' as const,
      severity: 'CRITICAL' as const,
      locationId: `01990000-0000-7000-8000-00000000020${index + 1}`,
      reason,
    },
    opportunity: {
      ...riskDetailFixture.opportunity!,
      id: OPPORTUNITY_ID,
      potentialRevenue: '31000.00',
    },
    contact: {
      id: `01990000-0000-7000-8000-00000000070${index + 1}`,
      displayName: 'Дмитрий Соколов',
    },
    service: { ...riskDetailFixture.service!, name: 'Полировка кузова' },
    channel: {
      ...riskDetailFixture.channel!,
      provider: 'VK_COMMUNITY' as const,
      name: `Продажи ${index ? 'Севера' : 'Центра'}`,
    },
    conversation: {
      ...riskDetailFixture.conversation!,
      id: index ? secondConversation : CONVERSATION_ID,
      lastMessage: {
        ...riskDetailFixture.conversation!.lastMessage!,
        preview: index ? 'Когда можно приехать на полировку?' : 'Сколько стоит полировка кузова?',
      },
    },
    externalLink: { url: null, kind: null, unavailableReason: 'PROVIDER_UNSUPPORTED' as const },
    actions: [],
    outcome: null,
    recommendation: null,
  }))
  const four = [
    ...details,
    ...details.map((detail, index) => ({
      ...detail,
      risk: { ...detail.risk, id: detail.risk.id.slice(0, -1) + (index + 3) },
      contact: { ...detail.contact, displayName: index ? 'Елена Волкова' : 'Михаил Орлов' },
    })),
  ]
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
  await page.route('**/api/v1/organization/onboarding', (route) =>
    route.fulfill({
      json: {
        complete: true,
        nextStep: null,
        steps: [],
        facts: {
          activeLocations: 2,
          locationsWithSchedule: 2,
          activeServices: 1,
          connections: 2,
          liveConnections: 2,
          telegramLinked: false,
        },
      },
    }),
  )
  await page.route(/\/api\/v1\/risks(?:\?|$)/, (route) =>
    route.fulfill({ json: { items: four, nextCursor: null } }),
  )
  for (const detail of details) {
    await page.route(`**/api/v1/risks/${detail.risk.id}`, (route) =>
      route.fulfill({ json: detail }),
    )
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
  return details
}
const sectionIds = [
  'risk-context-title',
  'risk-money-title',
  'risk-recommendation-title',
  'risk-work-title',
  'risk-history-title',
  'stages-title',
]
async function assertOrder(page: Page, width: number) {
  const sections = page
    .locator('.risk-workspace section[aria-labelledby]')
    .filter({ has: page.locator('h2:not(.sr-only)') })
  await expect
    .poll(async () =>
      (
        await sections.evaluateAll((items) => items.map((el) => el.getAttribute('aria-labelledby')))
      ).filter((id) => sectionIds.includes(id!)),
    )
    .toEqual(
      width < 768
        ? sectionIds
        : [
            'risk-context-title',
            'risk-work-title',
            'risk-history-title',
            'risk-money-title',
            'risk-recommendation-title',
            'stages-title',
          ],
    )
}
test('D4 R6 resize сохраняет экземпляры форм, черновик, фокус и responsive DOM order', async ({
  page,
}) => {
  await arrange(page, 'OWNER')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`/risks/${RISK_ID}`)
  const note = page.locator('[aria-labelledby=risk-action-title] textarea')
  await note.fill('Уже ответили клиенту, уточняем время')
  await note.evaluate((el) => {
    el.dataset.instanceMarker = 'same-instance'
  })
  const close = page.getByRole('button', { name: 'Закрыть риск…', exact: true })
  await close.evaluate((el) => {
    el.dataset.instanceMarker = 'single-close'
  })
  for (const width of [390, 834, 1440]) {
    await note.focus()
    await page.setViewportSize({ width, height: 1000 })
    await expect(note).toHaveValue('Уже ответили клиенту, уточняем время')
    await expect(note).toHaveAttribute('data-instance-marker', 'same-instance')
    await expect(note).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    if (width < 1024) await assertOrder(page, width)
    await expect(page.locator('#risk-action-title')).toHaveCount(1)
    await expect(close).toHaveAttribute('data-instance-marker', 'single-close')
    await expect(
      page
        .locator('[aria-labelledby="stages-title"]')
        .getByRole('button', { name: 'Закрыть риск…', exact: true }),
    ).toHaveCount(1)
  }
  // Keyboard activation gives all native browsers the same focused opener.
  await close.focus()
  await expect(close).toBeFocused()
  await close.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Закрыть риск?', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.evaluate((el) => {
    el.dataset.instanceMarker = 'same-dialog'
  })
  for (const width of [390, 834, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect(dialog).toHaveAttribute('data-instance-marker', 'same-dialog')
    await expect(dialog).toHaveCount(1)
  }
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(close).toBeFocused()
  await expect(note).toHaveValue('Уже ответили клиенту, уточняем время')
})

for (const role of ['OWNER', 'MANAGER'] as const)
  test(`D4 R6 denied/retry сохраняет снимок и не меняет риск ${role}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const details = await arrange(page, role)
    let mode: 'denied' | 'ready' | 'offline' = 'denied'
    await page.route(`**/api/v1/risks/${RISK_ID}`, (route) =>
      route.fulfill(
        mode === 'ready'
          ? { json: details[0] }
          : {
              status: mode === 'denied' ? 403 : 503,
              json: {
                error: {
                  code: mode === 'denied' ? 'FORBIDDEN' : 'SERVICE_UNAVAILABLE',
                  message: '',
                  traceId: 'r6-read',
                },
              },
            },
      ),
    )
    await page.goto(`/risks/${RISK_ID}?returnTo=/radar?severity=CRITICAL`)
    await expect(page.getByRole('heading', { name: 'Не удалось загрузить риск' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Взять в работу', exact: true })).toHaveCount(0)
    mode = 'ready'
    await page.getByRole('button', { name: 'Повторить', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Нет ответа клиенту', level: 1 })).toBeVisible()
    await assertOrder(page, 390)
    mode = 'offline'
    await page.getByRole('button', { name: 'Обновить', exact: true }).click()
    await expect(page.getByText('Не удалось обновить данные', { exact: true })).toBeVisible({
      timeout: 15000,
    })
    await expect(page.locator('[aria-labelledby=risk-reason-title]')).toContainText(reason)
    mode = 'ready'
    await page.getByRole('button', { name: 'Обновить', exact: true }).click()
    await expect(page.getByText('Не удалось обновить данные', { exact: true })).toHaveCount(0)
    let commands = 0
    await page.route(`**/api/v1/risks/${RISK_ID}/acknowledge`, (route) => {
      commands++
      return route.fulfill({
        status: 403,
        json: { error: { code: 'FORBIDDEN', message: '', traceId: 'r6-command' } },
      })
    })
    await page.getByRole('button', { name: 'Взять в работу', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Раздел недоступен')
    await expect(page.getByRole('button', { name: 'Взять в работу', exact: true })).toBeVisible()
    await expect(page.locator('.risk-heading')).toContainText('Новый')
    expect(commands).toBe(1)
    await expect(
      page.getByRole('link', { name: 'Открыть переписку', exact: true }),
    ).toHaveAttribute('href', new RegExp(CONVERSATION_ID))
  })

test('D5 M06: обязательный выбор, фокус и квитанция UNKNOWN на трёх ширинах', async ({
  page,
}, testInfo) => {
  await arrange(page, 'OWNER')
  const sends: unknown[] = []
  await page.route(`**/api/v1/opportunities/${OPPORTUNITY_ID}/revenue`, async (route) => {
    sends.push(route.request().postDataJSON())
    return route.fulfill({
      status: 201,
      json: {
        revenue: {
          id: 'rev-v2-unknown',
          opportunityId: OPPORTUNITY_ID,
          amount: '1500.50',
          currency: 'RUB',
          status: 'CONFIRMED',
          source: 'USER_CONFIRMED',
          confirmedBy: 'owner',
          confirmedAt: '2026-09-18T12:00:00Z',
        },
        attribution: {
          id: 'att-v2-unknown',
          revenueEventId: 'rev-v2-unknown',
          opportunityId: OPPORTUNITY_ID,
          type: 'UNKNOWN',
          createdAt: '2026-09-18T12:00:00Z',
        },
      },
    })
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`/risks/${RISK_ID}`)
  await page.getByRole('button', { name: 'Подтвердить оплату', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /^(Подтвердить оплату|Подтверждение оплаты)$/ })
  const amount = dialog.getByRole('textbox', { name: 'Сумма оплаты' })
  await amount.fill('1500,50')
  await dialog.getByRole('checkbox', { name: 'Я подтверждаю, что оплата получена' }).check()
  await expect(dialog.locator('input[name="attributionType"]:checked')).toHaveCount(0)
  const confirm = dialog.getByRole('button', { name: /Подтвердить 1\s*500,50/ })
  await confirm.click()
  await expect(dialog.getByText('Выберите связь с риском')).toBeVisible()
  await expect(dialog.locator('input[name="attributionType"]:focus')).toHaveCount(1)
  expect(sends).toEqual([])

  await dialog.getByRole('radio', { name: /Связь неизвестна/ }).check()
  await confirm.click()
  await expect(
    dialog.getByRole('heading', { name: 'Подтверждение оплаты', exact: true }),
  ).toBeVisible()
  await expect(
    dialog.getByText('Дмитрий Соколов · Полировка кузова', { exact: true }),
  ).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible()
  await expect(dialog.getByText('Оплата подтверждена')).toBeVisible()
  await expect(dialog.getByText(/1\s*500,50\s*₽ · Связь неизвестна/)).toBeVisible()
  await expect(dialog.getByText(/Возвращённая выручка не изменилась/)).toBeVisible()
  expect(sends).toEqual([{ amount: '1500.50', currency: 'RUB', attributionType: 'UNKNOWN' }])
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 834, height: 1194 },
    { width: 390, height: 844 },
  ]) {
    const { width } = viewport
    await page.setViewportSize(viewport)
    await expect(dialog.getByRole('button', { name: 'Готово' })).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    await dialog.screenshot({ path: testInfo.outputPath(`receipt-${width}.png`) })
  }
})
