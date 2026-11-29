import { test, expect, type Page, type Route } from '@playwright/test'
import { mockOwner, keepEventStreamOpen, RISK_ID, CONVERSATION_ID } from './fixtures/api'
import { cssAssetUrls } from './fixtures/css-asset-urls'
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
const date = '2026-10-23T10:22:00Z'
async function d4Fixture(page: Page, role: 'OWNER' | 'MANAGER') {
  await mockOwner(page, { role })
  await keepEventStreamOpen(page)
  await page.clock.setFixedTime(new Date('2026-10-23T12:40:00Z'))
  await page.addInitScript(() => localStorage.setItem('lidradar.radar.view', 'list'))
  const details = ['Центр', 'Север'].map((name, i) => ({
    ...riskDetailFixture,
    risk: {
      ...riskDetailFixture.risk,
      id: i ? secondRisk : RISK_ID,
      opportunityId: `01990000-0000-7000-8000-00000000040${i + 1}`,
      triggerMessageId: `01990000-0000-7000-8000-00000000080${i + 1}`,
      severity: 'CRITICAL',
      locationId: `01990000-0000-7000-8000-00000000020${i + 1}`,
      reason: 'Клиент спросил о цене и времени визита. Ответа нет больше 60 рабочих минут.',
      detectedAt: date,
      dueAt: '2026-10-23T10:00:00Z',
    },
    opportunity: {
      ...riskDetailFixture.opportunity!,
      id: `01990000-0000-7000-8000-00000000040${i + 1}`,
      locationId: `01990000-0000-7000-8000-00000000020${i + 1}`,
      serviceId: '01990000-0000-7000-8000-000000000501',
      potentialRevenue: '31000.00',
    },
    contact: { id: `01990000-0000-7000-8000-00000000070${i + 1}`, displayName: 'Дмитрий Соколов' },
    service: {
      ...riskDetailFixture.service!,
      id: '01990000-0000-7000-8000-000000000501',
      name: 'Полировка кузова',
    },
    channel: {
      ...riskDetailFixture.channel!,
      provider: 'VK_COMMUNITY',
      connectionId: `01990000-0000-7000-8000-00000000090${i + 1}`,
      name: i ? 'Продажи Севера' : 'Продажи Центра',
    },
    conversation: {
      ...riskDetailFixture.conversation!,
      id: i ? secondConversation : CONVERSATION_ID,
      contactId: `01990000-0000-7000-8000-00000000070${i + 1}`,
      lastMessage: {
        ...riskDetailFixture.conversation!.lastMessage!,
        id: `01990000-0000-7000-8000-00000000080${i + 1}`,
        preview: i ? 'Когда можно приехать на полировку?' : 'Сколько стоит полировка кузова?',
        sentAt: date,
      },
    },
    externalLink: { url: null, kind: null, unavailableReason: 'PROVIDER_UNSUPPORTED' },
    actions: [],
    outcome: null,
    recommendation: null,
  }))
  const json = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route('**/api/v1/locations', (route) =>
    json(route, {
      items: details.map((d, i) => ({
        id: d.risk.locationId,
        name: i ? 'Север' : 'Центр',
        active: true,
        timezone: 'Europe/Moscow',
        responseThresholdMinutes: 45,
        agreementThresholdMinutes: 120,
        businessHours: Array.from({ length: 7 }, (_, day) =>
          day === 6
            ? { weekday: 7, closed: true }
            : { weekday: day + 1, closed: false, opensAt: '10:00', closesAt: '19:00' },
        ),
        createdAt: date,
        updatedAt: date,
      })),
    }),
  )
  await page.route('**/api/v1/organization/onboarding', async (route) => {
    await json(route, {
      complete: true,
      nextStep: null,
      steps: ['ORGANIZATION', 'TARIFF', 'LOCATION', 'SERVICES', 'CHANNEL', 'TELEGRAM_LINK'].map(
        (key) => ({
          key,
          required: !['TARIFF', 'TELEGRAM_LINK'].includes(key),
          done: key !== 'TELEGRAM_LINK',
        }),
      ),
      facts: {
        activeLocations: 2,
        locationsWithSchedule: 2,
        activeServices: 1,
        connections: 2,
        liveConnections: 2,
        telegramLinked: false,
      },
      computedAt: '2026-10-23T12:40:00Z',
    })
  })
  await page.route('**/api/v1/organization/tariff', (route) =>
    json(route, {
      required: false,
      assignment: {
        tenantId: '01990000-0000-7000-8000-000000000001',
        tariffId: 'GROWTH',
        termsVersion: '2026-11-18.r8',
        revision: 1,
        selectedBy: '01990000-0000-7000-8000-000000000101',
        selectedAt: '2026-10-23T12:40:00Z',
      },
      locationUsed: 2,
      locationLimit: 2,
      sourceUsed: 2,
      sourceLimit: 4,
      seatUsed: role === 'OWNER' ? 1 : 2,
      seatLimit: 5,
    }),
  )
  await page.route('**/api/v1/radar**', (route) =>
    json(route, {
      openRisks: 2,
      criticalRisks: 2,
      potentialRevenue: '62000.00',
      confirmedRecoveredRevenue: '74000.00',
    }),
  )
  await page.route(/\/api\/v1\/risks(?:\?|$)/, (route) =>
    json(route, { items: details, nextCursor: null }),
  )
  for (const detail of details) {
    await page.route(`**/api/v1/risks/${detail.risk.id}`, (route) => json(route, detail))
    await page.route(`**/api/v1/risks/${detail.risk.id}/feedback`, (route) =>
      json(route, { feedback: null }),
    )
  }
  await page.route('**/api/v1/conversations**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/messages')) {
      const selected = url.pathname.includes(secondConversation) ? details[1]! : details[0]!
      return json(route, {
        items: [
          {
            message: {
              id: 'd4-3',
              direction: 'INCOMING',
              type: 'TEXT',
              text: selected.conversation.lastMessage.preview,
              sentAt: date,
              providerDeletedAt: null,
              contentErasedAt: null,
            },
            attachments: [],
          },
          {
            message: {
              id: 'd4-2',
              direction: 'OUTGOING',
              type: 'TEXT',
              text: 'Полный комплекс — 31 000 ₽. На завтра есть несколько окон.',
              sentAt: '2026-10-23T09:10:00Z',
              providerDeletedAt: null,
              contentErasedAt: null,
            },
            attachments: [],
          },
          {
            message: {
              id: 'd4-1',
              direction: 'INCOMING',
              type: 'IMAGE',
              text: null,
              sentAt: '2026-10-23T09:06:00Z',
              providerDeletedAt: null,
              contentErasedAt: null,
            },
            attachments: [{ id: 'image-1', mimeType: 'image/jpeg', sizeBytes: 245760 }],
          },
        ],
        nextCursor: null,
      })
    }
    const detail = details.find((d) => url.pathname.endsWith('/' + d.conversation.id))
    const item = (d: (typeof details)[number]) => ({
      conversation: {
        id: d.conversation.id,
        contactId: d.contact.id,
        connectionId: d.channel.connectionId,
        locationId: d.risk.locationId,
        status: 'ACTIVE',
        firstMessageAt: date,
        lastMessageAt: date,
        revision: 1,
        createdAt: date,
        updatedAt: date,
      },
      contact: d.contact,
      channel: d.channel,
      externalLink: d.externalLink,
      lastMessage: d.conversation.lastMessage,
      activeRisks: { count: 1, maxSeverity: 'CRITICAL' },
    })
    return json(route, detail ? item(detail) : { items: details.map(item), nextCursor: null })
  })
  // Complete both canonical opportunity graphs; no backend fallback for402.
  for (const detail of details)
    await page.route(`**/api/v1/opportunities/${detail.opportunity.id}`, (route) =>
      json(route, {
        opportunity: {
          id: detail.opportunity.id,
          conversationId: detail.conversation.id,
          serviceId: detail.service.id,
          stage: 'NEW',
          estimatedAmount: detail.opportunity.potentialRevenue,
          estimatedAmountConfidence: 0.8,
          currency: detail.opportunity.currency,
          openedAt: date,
          closedAt: null,
          createdAt: date,
          updatedAt: date,
        },
        stageHistory: [
          {
            id: '01990000-0000-7000-8000-00000000110' + detail.opportunity.id.slice(-1),
            opportunityId: detail.opportunity.id,
            fromStage: null,
            toStage: 'NEW',
            source: 'RULE',
            confidence: null,
            aiRunId: null,
            actorUserId: null,
            createdAt: date,
          },
        ],
      }),
    )
  return details
}
/** Pure preparation helper; no browser/network. R6 execution only after frozen SHA START. */
function makeLongFeed(
  details: readonly Awaited<ReturnType<typeof d4Fixture>>[number][],
  count = 30,
) {
  if (details.length < 2 || count < 20)
    throw new Error('Two canonical targets and at least20 rows required')
  const id = (kind: number, index: number) =>
    `01990000-0000-7000-8000-${String(kind * 1000 + index).padStart(12, '0')}`
  return Array.from({ length: count }, (_, index) => {
    if (index === 8) return details[0]
    if (index === 18) return details[1]
    const base = details[index % 2]!
    const opportunityId = id(4, index),
      conversationId = id(6, index),
      contactId = id(7, index)
    return {
      ...base,
      risk: { ...base.risk, id: id(3, index), opportunityId, triggerMessageId: id(8, index) },
      opportunity: { ...base.opportunity, id: opportunityId },
      contact: { ...base.contact, id: contactId, displayName: `Клиент ${index + 1}` },
      conversation: {
        ...base.conversation,
        id: conversationId,
        contactId,
        lastMessage: { ...base.conversation.lastMessage, id: id(8, index) },
      },
    }
  })
}
async function ready(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.images]
        .filter((i) => {
          const r = i.getBoundingClientRect()
          return (
            i.loading !== 'lazy' || (r.width && r.height && r.bottom > 0 && r.top < innerHeight)
          )
        })
        .map(async (i) => {
          await i.decode()
          if (!i.naturalWidth) throw Error('Empty image')
        }),
    )
  })
  const css = await page.evaluate(() => ({
    base: document.baseURI,
    values: [...document.querySelectorAll('*')].flatMap((el) => {
      const s = getComputedStyle(el)
      return [s.backgroundImage, s.maskImage, s.webkitMaskImage]
    }),
  }))
  await page.evaluate(
    async (urls) => {
      await Promise.all(
        urls.map(async (u) => {
          const i = new Image()
          i.src = u
          await i.decode()
          if (!i.naturalWidth) throw Error('Empty CSS asset')
        }),
      )
    },
    cssAssetUrls(css.values, css.base),
  )
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
}

test('OWNER1440 natural30 first301 restores exact tenant/query/position after detail and readonly thread', async ({
  page,
}) => {
  const unhandled: string[] = [],
    writes: string[] = [],
    tenantHeaders: string[] = []
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      unhandled.push(route.request().method() + ' ' + route.request().url())
      return route.fulfill({
        status: 599,
        json: { error: { code: 'UNHANDLED_REGRESSION_API', message: '', traceId: 'regression' } },
      })
    },
  )
  page.on('request', (r) => {
    if (
      /^\/api\/v1\/(risks|radar|opportunities|conversations)(?:[/?]|$)/.test(
        new URL(r.url()).pathname,
      )
    )
      tenantHeaders.push(r.headers()['x-tenant-id'] ?? '')
    if (
      new URL(r.url()).pathname.startsWith('/api/') &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method())
    )
      writes.push(r.method() + ' ' + r.url())
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  const details = await d4Fixture(page, 'OWNER')
  const naturalFeed = makeLongFeed(details)
  expect(naturalFeed).toHaveLength(30)
  expect(naturalFeed[8]!.risk.id).toBe(RISK_ID)
  await page.route(/\/api\/v1\/risks(?:\?|$)/, (r) =>
    r.fulfill({ json: { items: naturalFeed, nextCursor: null } }),
  )
  await page.goto('/radar?severity=CRITICAL')
  await ready(page)
  const card = page.locator(`[data-risk-id="${RISK_ID}"]`)
  await card.scrollIntoViewIfNeeded()
  const top = await page.evaluate(() => scrollY)
  expect(top).toBeGreaterThan(0)
  await card.getByRole('link', { name: /Разобрать риск/ }).click()
  await expect(page).toHaveURL(
    (u) =>
      u.pathname === `/risks/${RISK_ID}` &&
      u.searchParams.size === 1 &&
      u.searchParams.get('returnTo') === '/radar?severity=CRITICAL',
  )
  await page.getByRole('link', { name: 'Открыть переписку', exact: true }).click()
  await expect(page).toHaveURL(
    (u) =>
      u.pathname === `/conversations/${CONVERSATION_ID}` &&
      u.searchParams.size === 1 &&
      u.searchParams.get('riskReturn') === `/risks/${RISK_ID}?returnTo=/radar?severity=CRITICAL`,
  )
  const thread = page.locator('[aria-labelledby="conversation-title"]')
  await expect(thread).toContainText('VK · Продажи Центра · Центр')
  await expect(thread).toContainText('Только просмотр. Ответьте клиенту от имени сообщества в VK.')
  await page.screenshot({ path: test.info().outputPath('readonly-thread.png') })
  await page.getByRole('link', { name: 'К риску', exact: true }).click()
  await expect(page).toHaveURL(
    (u) =>
      u.pathname === `/risks/${RISK_ID}` &&
      u.searchParams.size === 1 &&
      u.searchParams.get('returnTo') === '/radar?severity=CRITICAL',
  )
  await page.getByRole('link', { name: 'К рискам', exact: true }).click()
  await expect(page).toHaveURL(
    (u) =>
      u.pathname === '/radar' &&
      u.searchParams.size === 1 &&
      u.searchParams.get('severity') === 'CRITICAL',
  )
  await expect(card).toContainText('Новый')
  await expect(page.locator('[data-risk-id]')).toHaveCount(30)
  await ready(page)
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - top))
    .toBeLessThanOrEqual(1)
  const settled = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const ys: number[] = []
        const sample = () => {
          ys.push(scrollY)
          if (ys.length === 3) resolve(ys)
          else requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      }),
  )
  expect(settled.every((y) => Math.abs(y - top) <= 1)).toBe(true)
  expect(unhandled).toEqual([])
  expect(writes).toEqual([])
  expect(tenantHeaders.length).toBeGreaterThan(0)
  expect(tenantHeaders.every((id) => id === '01990000-0000-7000-8000-000000000001')).toBe(true)
})

for (const { returnMethod, disappears } of [
  { returnMethod: 'Back', disappears: false },
  { returnMethod: 'ссылка', disappears: false },
  { returnMethod: 'ссылка', disappears: true },
] as const) {
  test(`MANAGER1440 natural30 second302 · ${returnMethod}${disappears ? ' · риск исчез' : ''}`, async ({
    page,
  }, testInfo) => {
    const tenant = '01990000-0000-7000-8000-000000000001'
    const radar = '/radar?severity=CRITICAL'
    const traffic: { method: string; path: string; tenant: string }[] = []
    const unhandled: string[] = []
    await page.route(
      (url) => url.pathname.startsWith('/api/'),
      (route) => {
        unhandled.push(new URL(route.request().url()).pathname)
        return route.fulfill({ status: 599 })
      },
    )
    page.on('request', (request) => {
      const { pathname, search } = new URL(request.url())
      if (!pathname.startsWith('/api/')) return
      traffic.push({
        method: request.method(),
        path: pathname + search,
        tenant: request.headers()['x-tenant-id'] ?? '',
      })
    })
    await page.setViewportSize({ width: 1440, height: 1000 })
    const feed = makeLongFeed(await d4Fixture(page, 'MANAGER'))
    expect(feed).toHaveLength(30)
    expect(feed[18]?.risk.id).toBe(secondRisk)
    expect(feed[8]?.contact.displayName).toBe(feed[18]?.contact.displayName)
    let visibleFeed = feed
    await page.route(/\/api\/v1\/risks(?:\?|$)/, (route) =>
      route.fulfill({ json: { items: visibleFeed, nextCursor: null } }),
    )

    await page.goto(radar)
    const card = page.locator(`[data-risk-id="${secondRisk}"]`)
    const link = card.getByRole('link', { name: /Разобрать риск/ })
    await link.scrollIntoViewIfNeeded()
    await ready(page)
    const point = await link.boundingBox()
    expect(point).not.toBeNull()
    await page.mouse.move(point!.x + point!.width / 2, point!.y + point!.height / 2)
    async function measure(riskCard = card) {
      return riskCard.evaluate((element) => ({
        y: window.scrollY,
        anchor: element.getBoundingClientRect().top,
        scrollOwner: document.scrollingElement?.tagName,
        url: location.pathname + location.search,
      }))
    }
    const before = await measure()
    expect(before.y).toBeGreaterThan(0)
    await page.mouse.down()
    await page.mouse.up()
    const isRisk = (u: URL) =>
      u.pathname === `/risks/${secondRisk}` &&
      u.searchParams.size === 1 &&
      u.searchParams.get('returnTo') === radar
    await expect(page).toHaveURL(isRisk)
    await page.getByRole('link', { name: 'Открыть переписку', exact: true }).click()
    await expect(page).toHaveURL(
      (u) =>
        u.pathname === `/conversations/${secondConversation}` &&
        u.searchParams.size === 1 &&
        u.searchParams.get('riskReturn') === `/risks/${secondRisk}?returnTo=${radar}`,
    )
    const thread = page.locator('[aria-labelledby="conversation-title"]')
    await expect(thread).toContainText('VK · Продажи Севера · Север')
    await expect(thread).toContainText('Только просмотр')
    if (disappears) visibleFeed = feed.filter((item) => item.risk.id !== secondRisk)
    if (returnMethod === 'Back') await page.goBack()
    else await page.getByRole('link', { name: 'К риску', exact: true }).click()
    await expect(page).toHaveURL(isRisk)
    if (returnMethod === 'Back') await page.goBack()
    else await page.getByRole('link', { name: 'К рискам', exact: true }).click()
    await expect(page).toHaveURL((u) => u.pathname + u.search === radar)
    await expect(page.locator('[data-risk-id]')).toHaveCount(visibleFeed.length)
    if (disappears) await expect(card).toHaveCount(0)
    await ready(page)

    const returnedCard = disappears ? page.locator(`[data-risk-id="${feed[19]?.risk.id}"]`) : card
    const after = await measure(returnedCard)
    const writes = traffic.filter(({ method }) =>
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method),
    )
    await testInfo.attach('scroll-measurement', {
      body: JSON.stringify({ before, after, writes, unhandled, traffic }, null, 2),
      contentType: 'application/json',
    })
    console.log(JSON.stringify({ returnMethod, before, after, writes, unhandled }))
    expect(unhandled).toEqual([])
    expect(writes).toEqual([])
    expect(after.scrollOwner).toBe('HTML')
    expect(
      traffic
        .filter(({ path }) =>
          /^\/api\/v1\/(risks|radar|opportunities|conversations)(?:[/?]|$)/.test(path),
        )
        .map((entry) => entry.tenant),
    ).toEqual(expect.arrayContaining([tenant]))
    expect(
      traffic
        .filter(({ path }) =>
          /^\/api\/v1\/(risks|radar|opportunities|conversations)(?:[/?]|$)/.test(path),
        )
        .every((entry) => entry.tenant === tenant),
    ).toBe(true)
    if (!disappears) expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(after.anchor - before.anchor)).toBeLessThanOrEqual(1)
  })
}

test('D4 обновление сохраняет видимый якорь, смена группы сбрасывает cursor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  let feed = makeLongFeed(await d4Fixture(page, 'MANAGER'))
  const requests: { active: string | null; status: string | null; cursor: string | null }[] = []
  await page.route(/\/api\/v1\/risks(?:\?|$)/, (route) => {
    const query = new URL(route.request().url()).searchParams
    const entry = {
      active: query.get('active'),
      status: query.get('status'),
      cursor: query.get('cursor'),
    }
    requests.push(entry)
    if (entry.status === 'OPEN')
      return route.fulfill({ json: { items: feed.slice(0, 5), nextCursor: null } })
    const items = entry.cursor ? feed.slice(15) : feed.slice(0, 15)
    return route.fulfill({ json: { items, nextCursor: entry.cursor ? null : 'page-2' } })
  })
  await page.goto('/radar?severity=CRITICAL')
  await page.getByRole('button', { name: 'Показать ещё' }).click()
  await expect(page.locator('[data-risk-id]')).toHaveCount(30)
  const card = page.locator(`[data-risk-id="${secondRisk}"]`)
  await card.scrollIntoViewIfNeeded()
  await ready(page)
  const visibleAnchor = page.locator('[data-risk-id]').filter({
    visible: true,
  })
  const firstVisible = await visibleAnchor.evaluateAll((items) =>
    items
      .find((item) => {
        const rect = item.getBoundingClientRect()
        return rect.bottom > 0 && rect.top < window.innerHeight
      })
      ?.getAttribute('data-risk-id'),
  )
  expect(firstVisible).toBeTruthy()
  const anchor = page.locator(`[data-risk-id="${firstVisible}"]`)
  const top = await anchor.evaluate((item) => item.getBoundingClientRect().top)
  feed = feed.slice(1)
  await page.getByRole('button', { name: /Обновить Radar/ }).evaluate((button) => {
    // Автоматизированное обновление на длинной ленте без прокрутки к кнопке.
    ;(button as HTMLButtonElement).click()
  })
  await expect(page.locator('[data-risk-id]')).toHaveCount(29)
  await expect
    .poll(async () =>
      Math.abs((await anchor.evaluate((item) => item.getBoundingClientRect().top)) - top),
    )
    .toBeLessThanOrEqual(1)

  await page.getByRole('button', { name: 'Новые', exact: true }).click()
  await expect(page).toHaveURL(/status=OPEN/)
  await expect(page.locator('[data-risk-id]')).toHaveCount(5)
  const remainingBefore = requests.length
  await page.getByRole('button', { name: 'Все риски', exact: true }).click()
  await expect(page).toHaveURL((url) => !url.searchParams.has('status'))
  await expect(page.locator('[data-risk-id]')).toHaveCount(15)
  await expect(page.getByRole('button', { name: 'Показать ещё' })).toBeVisible()
  expect(requests.slice(remainingBefore)).toEqual([{ active: 'true', status: null, cursor: null }])
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})
