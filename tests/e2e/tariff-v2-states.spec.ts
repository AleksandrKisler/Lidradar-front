import { expect, test, type Page, type TestInfo } from '@playwright/test'
import type { components } from '../../src/shared/api/generated/schema'
import { mockOwner, TENANT_ID, keepEventStreamOpen } from './fixtures/api'
import { settingsTeamFixture } from './fixtures/settings-team'

type OrganizationTariff = components['schemas']['OrganizationTariff']

async function continueToLocation(page: Page): Promise<void> {
  await expect(page.getByTestId('tariff-state-panel')).toContainText('Назначен Growth')
  await page.getByRole('button', { name: 'К точке и графику', exact: true }).click()
  await expect(page).toHaveURL(/\/onboarding\/location$/)
}

const plans = () =>
  [
    {
      id: 'START',
      sourceLimit: 2,
      locationLimit: 1,
      seatLimit: 2,
      conversationThreshold: 500,
      messageThreshold: 6000,
      monthlyPriceMinor: 99000,
    },
    {
      id: 'GROWTH',
      sourceLimit: 4,
      locationLimit: 2,
      seatLimit: 5,
      conversationThreshold: 1000,
      messageThreshold: 20000,
      monthlyPriceMinor: 199000,
    },
    {
      id: 'PRO',
      sourceLimit: 8,
      locationLimit: 3,
      seatLimit: 10,
      conversationThreshold: 2000,
      messageThreshold: 40000,
      monthlyPriceMinor: 349000,
    },
  ].map((item) => ({ ...item, currency: 'RUB', status: 'BETA', termsVersion: '2026-11-18.r8' }))
const assigned = (tariffId = 'START') => ({
  tenantId: TENANT_ID,
  tariffId,
  termsVersion: '2026-11-18.r8',
  revision: 4,
  selectedBy: '01990000-0000-7000-8000-000000000101',
  selectedAt: '2026-10-25T11:30:00Z',
})
async function fixture(
  page: Page,
  current: ReturnType<typeof assigned> | null = null,
  access: Pick<OrganizationTariff, 'freeAccess' | 'freeAccessDetails'> = {},
) {
  await mockOwner(page, { events: 'silent' })
  await keepEventStreamOpen(page)
  const state = {
    catalog: plans(),
    assignment: current,
    usage: { locationUsed: 0, sourceUsed: 0, seatUsed: 1 },
    mode: 'ok',
    posts: [] as { body: Record<string, unknown>; key: string | undefined }[],
    reads: 0,
    readinessReads: 0,
    assignmentReadError: false,
    readinessReadError: false,
    staleAssignment: false,
    staleReadiness: false,
    gate: null as Promise<void> | null,
  }
  await page.route('**/api/v1/organization/tariffs', (route) =>
    route.fulfill({ json: { items: state.catalog } }),
  )
  await page.route('**/api/v1/organization/tariff', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      state.posts.push({ body, key: route.request().headers()['idempotency-key'] })
      if (state.mode === 'lost') return route.abort('failed')
      if (state.mode === 'rejected')
        return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT', message: '' } } })
      if (state.gate) await state.gate
      state.assignment = {
        ...assigned(body.tariffId),
        termsVersion: body.termsVersion,
        revision: body.expectedRevision + 1,
      }
      if (state.mode === 'committed-without-response') return route.abort('failed')
      return route.fulfill({ json: state.assignment })
    }
    state.reads++
    if (state.assignment && state.assignmentReadError)
      return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: '' } } })
    const assignment =
      state.assignment && state.staleAssignment
        ? { ...state.assignment, revision: state.assignment.revision + 1 }
        : state.assignment
    const plan = state.catalog.find((item) => item.id === state.assignment?.tariffId)
    return route.fulfill({
      json: {
        ...access,
        required: state.assignment === null,
        assignment,
        ...state.usage,
        locationLimit: plan?.locationLimit ?? null,
        sourceLimit: plan?.sourceLimit ?? null,
        seatLimit: plan?.seatLimit ?? null,
      },
    })
  })
  // Keep progress and caller resources consistent with the current-tariff tuple.
  await page.route('**/api/v1/locations', (route) =>
    route.fulfill({
      json: {
        items: Array.from({ length: state.usage.locationUsed }, (_, index) => ({
          id: `01990000-0000-7000-8000-${String(201 + index).padStart(12, '0')}`,
          name: index ? 'Север' : 'Центр',
          timezone: 'Europe/Moscow',
          active: true,
          responseThresholdMinutes: 45,
          agreementThresholdMinutes: 120,
          businessHours: Array.from({ length: 7 }, (_, day) =>
            day === 6
              ? { weekday: 7, closed: true }
              : { weekday: day + 1, closed: false, opensAt: '10:00', closesAt: '19:00' },
          ),
          createdAt: '2026-11-18T09:00:00Z',
          updatedAt: '2026-11-18T09:00:00Z',
        })),
      },
    }),
  )
  await page.route('**/api/v1/services**', (route) => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/organization/onboarding', (route) => {
    state.readinessReads++
    if (state.assignment && state.readinessReadError)
      return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: '' } } })
    const tariffDone = state.assignment !== null && !state.staleReadiness
    return route.fulfill({
      json: {
        complete: false,
        nextStep: tariffDone ? 'LOCATION' : 'TARIFF',
        steps: ['ORGANIZATION', 'TARIFF', 'LOCATION', 'SERVICES', 'CHANNEL', 'TELEGRAM_LINK'].map(
          (key) => ({
            key,
            required: key !== 'TELEGRAM_LINK',
            done:
              key === 'ORGANIZATION' ||
              (key === 'TARIFF' && tariffDone) ||
              (key === 'LOCATION' && state.usage.locationUsed > 0),
          }),
        ),
        facts: {
          activeLocations: state.usage.locationUsed,
          locationsWithSchedule: state.usage.locationUsed,
          activeServices: 0,
          connections: state.usage.sourceUsed,
          liveConnections: state.usage.sourceUsed,
          telegramLinked: false,
        },
        computedAt: '2026-11-24T18:00:00Z',
      },
    })
  })
  return state
}
async function capture(page: Page, info: TestInfo, state: string) {
  if (info.project.name !== 'chromium') return
  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
  })
  await page.screenshot({
    path: info.outputPath(`${state}.png`),
    fullPage: false,
    animations: 'disabled',
  })
}
test.describe('подтверждённая бета компании', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' })

  test('бесплатные условия видны до явного подтверждения тарифа', async ({ page }) => {
    const mobile = test.info().project.use.isMobile
    if (!mobile) await page.setViewportSize({ width: 1440, height: 1100 })
    const f = await fixture(page, null, {
      freeAccess: {
        status: 'KNOWN',
        endsAt: '2027-04-14T19:00:00Z',
        timeZone: 'Asia/Yekaterinburg',
        expired: false,
      },
      freeAccessDetails: {
        kind: 'CLOSED_BETA',
        betaEndsAt: '2027-03-31T19:00:00Z',
        betaEnded: false,
      },
    })
    await page.goto('/onboarding/plan')
    const betaUntil = 'Компания участвует в закрытой бете по 31 марта 2027 включительно.'
    const freeUntil = 'Бесплатный доступ по 14 апреля 2027 включительно (Asia/Yekaterinburg).'
    await expect(page.getByText(betaUntil, { exact: false })).toBeVisible()
    await expect(page.getByText(freeUntil, { exact: false })).toBeVisible()
    await expect(
      page.getByText('0 ₽', { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible()
    await expect(
      page.locator('s').filter({ hasText: /^1\s990 ₽\/мес\.$/, visible: true }),
    ).toBeVisible()
    const badges = page.getByText('BETA', { exact: true }).filter({ visible: true })
    const confirm = page.getByRole('button', { name: 'Подтвердить тариф', exact: true })
    await expect(badges).toHaveCount(mobile ? 1 : 3)
    await expect(confirm).toBeDisabled()
    if (!mobile) {
      await page.setViewportSize({ width: 834, height: 1194 })
      await expect(badges).toHaveCount(3)
      // Общая оболочка оставляет под действием 40 px.
      await expect
        .poll(async () => {
          const box = await confirm.boundingBox()
          return box && 1194 - box.y - box.height
        })
        .toBe(40)
      await page.setViewportSize({ width: 1440, height: 1100 })
    }
    expect(f.posts).toHaveLength(0)

    const help = page.getByRole('button', { name: 'Подробнее о тарифах', exact: true })
    await help.click()
    const dialog = page.getByRole('dialog', { name: 'Условия тарифов', exact: true })
    await expect(dialog).toContainText(betaUntil)
    await expect(dialog).toContainText(freeUntil)
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await expect(help).toBeFocused()
    await page.getByRole('radio', { name: 'Growth', exact: true }).check()
    expect(f.posts).toHaveLength(0)

    await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).click()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    expect(f.posts).toHaveLength(1)
  })
})
test(`help and pending states`, async ({ page }, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1100]

  await page.setViewportSize({ width: width!, height: height! })
  const f = await fixture(page)
  await page.goto('/onboarding/plan')
  if (width! >= 768)
    await expect(
      page
        .getByRole('navigation', { name: 'Шаги начала работы' })
        .getByRole('button', { name: /^Точка и график/ }),
    ).not.toHaveAccessibleName(/выполнено/)
  const none = page.getByRole('button', { name: 'Подтвердить тариф', exact: true })
  await expect(none).toBeDisabled()
  expect(await none.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgb(243, 245, 249)',
  )
  expect(f.posts).toHaveLength(0)
  await capture(page, info, `first-none-${width}`)
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  const help = page.getByRole('button', { name: 'Подробнее о тарифах', exact: true })
  await help.click()
  const dialog = page.getByRole('dialog', { name: 'Условия тарифов', exact: true })
  await expect(dialog).toContainText('Вы выбрали Growth')
  await expect(dialog.getByRole('button', { name: 'Закрыть окно', exact: true })).toHaveCSS(
    'border-color',
    'rgb(116, 130, 152)',
  )
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toHaveCSS(
    'border-color',
    'rgb(116, 130, 152)',
  )
  await expect(dialog).toContainText('2 точки · 5 мест · 4 подключения')
  const geometry = (await dialog.boundingBox())!
  expect(geometry.width).toBe(width === 390 ? 390 : 640)
  expect(geometry.height).toBe(width === 390 ? 844 : 900)
  expect(geometry.x).toBe((width! - geometry.width) / 2)
  await capture(page, info, `help-${width}`)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(help).toBeFocused()
  let release!: () => void
  f.gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).dblclick()
  await expect.poll(() => f.posts.length).toBe(1)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('tariff-state-panel')).toContainText('Сохраняем Growth')
  await expect(page.getByRole('button', { name: 'Сохраняем…', exact: true })).toBeDisabled()
  await expect(page.getByRole('radio', { name: 'Growth', exact: true })).toBeDisabled()
  expect(
    await page
      .getByRole('button', { name: 'Сохраняем…', exact: true })
      .locator('svg')
      .evaluate((el) => {
        const walker = document.createTreeWalker(el.parentElement!, NodeFilter.SHOW_TEXT)
        let label: Node | null
        while ((label = walker.nextNode())) if (label.textContent?.includes('Сохраняем')) break
        if (!label) throw new Error('Busy label missing')
        const range = document.createRange()
        range.selectNodeContents(label)
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          afterLabel: rect.x + rect.width / 2 > range.getBoundingClientRect().right,
          width: parseFloat(style.width),
          height: parseFloat(style.height),
        }
      }),
  ).toEqual({ afterLabel: true, width: 20, height: 20 })
  await expect(page.getByRole('button', { name: 'Сохраняем…', exact: true })).toBeVisible()
  await expect(page.locator('.onboarding-actions').getByRole('button')).toHaveCount(1)
  await capture(page, info, `first-wait-${width}`)
  release()
  await expect(page).toHaveURL(/\/onboarding\/location$/)
  expect(f.posts).toHaveLength(1)
  expect(f.posts[0]!.body).toMatchObject({
    tariffId: 'GROWTH',
    termsVersion: '2026-11-18.r8',
    expectedRevision: 0,
  })
})
test(`unknown read before replay`, async ({ page }, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1100]

  await page.setViewportSize({ width: width!, height: height! })
  const f = await fixture(page)
  f.mode = 'lost'
  await page.goto('/onboarding/plan')
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).click()
  await expect(page.getByTestId('tariff-state-panel')).toContainText('Результат пока неизвестен')
  await expect(
    page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Повторить подтверждение', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByTestId('tariff-state-panel').getByText('Условия от 18.11.2026', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Проверить назначение', exact: true }),
  ).toBeVisible()
  await expect(page.locator('.onboarding-actions').getByRole('button')).toHaveCount(1)
  await capture(page, info, `unknown-${width}`)
  if (width === 390) {
    await page.getByRole('link', { name: 'Назад', exact: true }).click()
    await expect(page).toHaveURL(/\/onboarding\/company$/)
    await page.goBack()
    await expect(page.getByTestId('tariff-state-panel')).toContainText('Результат пока неизвестен')
    await expect(page.getByRole('radio', { name: 'Growth', exact: true })).toBeChecked()
    expect(f.posts).toHaveLength(1)
  }
  const reads = f.reads
  await page.getByRole('button', { name: 'Проверить назначение', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Повторить подтверждение', exact: true }),
  ).toBeVisible()
  expect(f.reads).toBeGreaterThan(reads)
  expect(f.posts).toHaveLength(1)
  f.mode = 'ok'
  await page.getByRole('button', { name: 'Повторить подтверждение', exact: true }).click()
  await continueToLocation(page)
  expect(f.posts).toHaveLength(2)
  expect(f.posts[1]).toEqual(f.posts[0])
})
test('потеря ответа после записи оставляет явный переход после сверки', async ({ page }) => {
  const f = await fixture(page)
  f.mode = 'committed-without-response'
  await page.goto('/onboarding/plan')
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).click()
  const verify = page.getByRole('button', { name: 'Проверить назначение', exact: true })
  await expect(verify).toBeVisible()
  await expect(page).toHaveURL(/\/onboarding\/plan$/)
  const reads = f.reads
  await verify.click()
  await expect(page.getByTestId('tariff-state-panel')).toContainText('Назначен Growth')
  expect(f.reads).toBeGreaterThan(reads)
  expect(f.posts).toHaveLength(1)
  await expect(page).toHaveURL(/\/onboarding\/plan$/)
  await continueToLocation(page)
  expect(f.posts).toHaveLength(1)
})

test('однозначный отказ оставляет проверку назначения без POST', async ({ page }) => {
  const f = await fixture(page)
  f.mode = 'rejected'
  await page.goto('/onboarding/plan')
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  const confirm = page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true })
  await confirm.click()
  await expect(page.getByRole('alert')).toContainText('Не удалось подтвердить тариф')
  await expect(page).toHaveURL(/\/onboarding\/plan$/)
  const reads = f.reads
  await page.getByRole('button', { name: 'Проверить назначение', exact: true }).click()
  await expect(confirm).toBeEnabled()
  expect(f.reads).toBeGreaterThan(reads)
  expect(f.posts).toHaveLength(1)
})

for (const scenario of [
  'assignmentReadError',
  'readinessReadError',
  'staleAssignment',
  'staleReadiness',
] as const) {
  test(`первый тариф: восстановление после ${scenario}`, async ({ page }) => {
    const f = await fixture(page)
    f[scenario] = true
    await page.goto('/onboarding/plan')
    await page.getByRole('radio', { name: 'Growth', exact: true }).check()
    await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).click()
    const error = page.getByTestId('tariff-accepted-read-error')
    await expect(error).toContainText('Не удалось подтвердить назначение')
    await expect(page).toHaveURL(/\/onboarding\/plan$/)
    expect(f.posts).toHaveLength(1)

    const verify = error.getByRole('button', { name: 'Проверить назначение', exact: true })
    if (scenario === 'staleReadiness') {
      const readinessReads = f.readinessReads
      await verify.click()
      await expect.poll(() => f.readinessReads).toBeGreaterThan(readinessReads)
      await expect(verify).toBeVisible()
      await expect(page).toHaveURL(/\/onboarding\/plan$/)
      expect(f.posts).toHaveLength(1)
    }
    if (scenario !== 'staleAssignment') f[scenario] = false
    const { reads, readinessReads } = f
    await verify.click()
    const panel = page.getByTestId('tariff-state-panel')
    if (scenario === 'staleAssignment') {
      await expect(panel).toContainText('Действует Growth')
      await expect(panel).not.toContainText('Назначение Growth подтверждено')
    } else {
      await expect(panel).toContainText('Назначен Growth')
    }
    await expect(page).toHaveURL(/\/onboarding\/plan$/)
    expect(f.reads).toBeGreaterThan(reads)
    expect(f.readinessReads).toBeGreaterThan(readinessReads)
    await page.getByRole('button', { name: 'К точке и графику', exact: true }).click()
    await expect(page).toHaveURL(/\/onboarding\/location$/)
    expect(f.posts).toHaveLength(1)
  })
}

test('незавершённый TARIFF закрывает шаг 3 в степпере и по прямому адресу', async ({ page }) => {
  const f = await fixture(page)
  f.staleReadiness = true
  await page.goto('/onboarding/plan')
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  await page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }).click()
  await expect(page.getByTestId('tariff-accepted-read-error')).toBeVisible()

  const progress = page.getByRole('navigation', { name: 'Шаги начала работы' })
  if ((page.viewportSize()?.width ?? 1440) < 768)
    await progress.getByRole('button', { name: 'Все шаги', exact: true }).click()
  await expect(progress.getByRole('button', { name: /^Точка и график/ })).toBeDisabled()

  const verify = page.getByRole('button', { name: 'Проверить назначение', exact: true })
  await page.reload()
  await expect(page.getByText('Тариф сохранён', { exact: true })).toBeVisible()
  await expect(verify).toBeEnabled()

  await page.goto('/onboarding/location')
  await expect(page).toHaveURL(/\/onboarding\/plan$/)
  await expect(verify).toBeEnabled()
  expect(f.posts).toHaveLength(1)

  f.staleReadiness = false
  const { reads, readinessReads } = f
  await verify.click()
  const advance = page.getByRole('button', { name: 'К точке и графику', exact: true })
  await expect(advance).toBeEnabled()
  await expect(page).toHaveURL(/\/onboarding\/plan$/)
  expect(f.reads).toBeGreaterThan(reads)
  expect(f.readinessReads).toBeGreaterThan(readinessReads)
  await advance.click()
  await expect(page).toHaveURL(/\/onboarding\/location$/)
  expect(f.posts).toHaveLength(1)
})

for (const cancel of ['onboarding', 'settings']) {
  test(`changed decline retained ${cancel}`, async ({ page }, info) => {
    const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1100]

    await page.setViewportSize({ width: width!, height: height! })
    const f = await fixture(page, assigned())
    const comparisonURL =
      cancel === 'settings' ? '/settings/tariff?from=locations' : '/onboarding/plan?from=locations'
    await page.goto(comparisonURL)
    await expect(page.getByRole('radio', { name: 'Start', exact: true })).toBeChecked()
    await page.getByRole('radio', { name: 'Growth', exact: true }).check()
    f.catalog = f.catalog.map((item) =>
      item.id === 'GROWTH' ? { ...item, termsVersion: '2026-11-23.r9' } : item,
    )
    await page.getByRole('button', { name: 'Подтвердить Growth', exact: true }).click()
    const warning = page.getByTestId('tariff-offer-warning')
    await expect(warning).toContainText('продолжает действовать Start')
    const order = await page.evaluate(() => {
      const w = document.querySelector('[data-testid=tariff-offer-warning]')!,
        field = document.querySelector('fieldset')!,
        panel = document.querySelector('[data-testid=tariff-state-panel]')!
      return {
        afterCards: !!(field.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING),
        beforePanel: !!(w.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING),
      }
    })
    expect(order).toEqual({ afterCards: true, beforePanel: true })
    expect(f.posts).toHaveLength(0)
    await expect(
      page.getByRole('button', { name: 'Подтвердить Growth', exact: true }),
    ).toBeDisabled()
    await capture(page, info, `changed-${cancel}-${width}`)
    if (cancel === 'settings')
      await page.getByRole('button', { name: 'Отмена', exact: true }).click()
    else if (width === 390) await page.getByRole('link', { name: 'Назад', exact: true }).click()
    else await page.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(page).toHaveURL(
      cancel === 'settings' ? /\/settings\/company$/ : /\/onboarding\/location$/,
    )
    await page.goBack()
    await expect(page).toHaveURL(new URL(comparisonURL, page.url()).href)
    await expect(page.getByRole('radio', { name: 'Start', exact: true })).toBeChecked()
    await expect(page.getByTestId('tariff-state-panel')).toContainText('Start на прежних условиях')
    if (cancel === 'onboarding')
      await expect(page.getByTestId('tariff-state-panel')).toContainText(
        'Предложение Growth от 23.11.2026',
      )
    else await expect(page.getByTestId('tariff-state-panel')).toContainText('Условия от 18.11.2026')
    await expect(
      page.getByRole('button', {
        name: cancel === 'settings' ? 'Вернуться к точкам' : 'К точке и графику',
        exact: true,
      }),
    ).toBeEnabled()
    expect(f.assignment).toMatchObject({
      tariffId: 'START',
      termsVersion: '2026-11-18.r8',
      revision: 4,
    })
    expect(f.posts).toHaveLength(0)
    await capture(page, info, `retained-${cancel}-${width}`)
  })
}
test(`revision acknowledgement and wait`, async ({ page }, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1100]

  await page.setViewportSize({ width: width!, height: height! })
  const f = await fixture(page, assigned())
  await page.goto('/onboarding/plan?from=locations')
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  f.catalog = f.catalog.map((item) =>
    item.id === 'GROWTH' ? { ...item, termsVersion: '2026-11-23.r9' } : item,
  )
  await page.getByRole('button', { name: 'Подтвердить Growth', exact: true }).click()
  await expect(page.getByTestId('tariff-offer-warning')).toBeVisible()
  expect(f.posts).toHaveLength(0)
  await page.getByRole('button', { name: 'Я проверил новые условия', exact: true }).click()
  let release!: () => void
  f.gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.getByRole('button', { name: 'Подтвердить Growth', exact: true }).click()
  await expect.poll(() => f.posts.length).toBe(1)
  await expect(page.getByTestId('tariff-state-panel')).toContainText('Сохраняем Growth')
  await expect(page.getByTestId('tariff-state-panel')).toContainText('Условия от 23.11.2026')
  await expect(page.getByRole('button', { name: 'Сохраняем…', exact: true })).toBeDisabled()
  expect(
    await page
      .getByRole('button', { name: 'Сохраняем…', exact: true })
      .locator('svg')
      .evaluate((el) => {
        const walker = document.createTreeWalker(el.parentElement!, NodeFilter.SHOW_TEXT)
        let label: Node | null
        while ((label = walker.nextNode())) if (label.textContent?.includes('Сохраняем')) break
        if (!label) throw new Error('Busy label missing')
        const range = document.createRange()
        range.selectNodeContents(label)
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          afterLabel: rect.x + rect.width / 2 > range.getBoundingClientRect().right,
          width: parseFloat(style.width),
          height: parseFloat(style.height),
        }
      }),
  ).toEqual({ afterLabel: true, width: 20, height: 20 })
  await expect(page.getByRole('button', { name: 'Сохраняем…', exact: true })).toBeVisible()
  await expect(page.locator('.onboarding-actions').getByRole('button')).toHaveCount(1)
  await capture(page, info, `revision-wait-${width}`)
  release()
  await continueToLocation(page)
  expect(f.posts[0]!.body).toMatchObject({
    tariffId: 'GROWTH',
    termsVersion: '2026-11-23.r9',
    expectedRevision: 4,
  })
})
test(`first refusal and valid Growth downgrade`, async ({ page, browserName }, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1100]

  await page.setViewportSize({ width: width!, height: height! })
  const f = await fixture(page)
  f.usage = { locationUsed: 1, sourceUsed: 3, seatUsed: 3 }
  await page.goto('/onboarding/plan')
  await page.getByRole('radio', { name: 'Start', exact: true }).click()
  const refusal = page.getByTestId('tariff-refusal')
  await expect(page.getByRole('link', { name: 'Аккаунт', exact: true })).toHaveCount(0)
  await expect(refusal).toContainText('Тариф ещё не назначен')
  await expect(refusal).toContainText('Подключения: занято 3, на Start доступно 2')
  await expect(refusal).toContainText('Места команды: занято 3, на Start доступно 2')
  await expect(
    page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }),
  ).toHaveCount(0)
  if (width === 1440) await page.setViewportSize({ width: 1440, height: 1016 })
  await capture(page, info, `first-refusal-${width}`)
  if (width === 1440) await page.setViewportSize({ width: 1440, height: 1100 })
  await expect(refusal.getByRole('button')).toHaveCount(2)
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (const key of [tab, `Shift+${tab}`])
    for (let index = 0; index < 4; index++) {
      await page.keyboard.press(key)
      expect(await refusal.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    }
  await page.getByRole('button', { name: 'Назад к сравнению', exact: true }).click()
  await expect(refusal).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'Start', exact: true })).toBeFocused()
  await expect(
    page.getByRole('button', { name: 'Подтвердить и продолжить', exact: true }),
  ).toBeDisabled()
  expect(f.posts).toHaveLength(0)
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  await page.getByRole('radio', { name: 'Start', exact: true }).click()
  await expect(refusal).toBeVisible()
  await page.getByRole('button', { name: 'Посмотреть Growth', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'Growth', exact: true })).toBeChecked()
  expect(f.assignment).toBeNull()
  await expect(page.getByRole('radio', { name: 'Growth', exact: true })).toBeFocused()
  expect(f.posts).toHaveLength(0)
  f.assignment = assigned('GROWTH')
  f.usage = { locationUsed: 2, sourceUsed: 2, seatUsed: 2 }
  await page.goto('/onboarding/plan?from=locations')
  await page.getByRole('radio', { name: 'Start', exact: true }).check()
  const panel = page.getByTestId('tariff-state-panel')
  const reason = panel.getByRole('alert')
  await expect(reason).toContainText('В организации 2 точки, на Start доступна 1.')
  await expect(page.getByRole('heading', { name: 'Сравнить тарифы', exact: true })).toBeVisible()
  const blocked = page.getByRole('button', { name: 'Переход недоступен', exact: true })
  await expect(blocked).toBeDisabled()
  await expect(blocked.locator('img')).toHaveCount(0)
  if (width === 390) {
    await reason.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => scrollY)).toBe(0)
    const [box, footer] = await Promise.all([reason.boundingBox(), blocked.boundingBox()])
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(footer!.y)
    await expect(reason).toBeInViewport({ ratio: 1 })
  } else {
    await expect(page.getByText('Студия «Блик» · Точки', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Отмена', exact: true })).toBeVisible()
  }
  await capture(page, info, `valid-growth-downgrade-${width}`)
  expect(f.assignment.tariffId).toBe('GROWTH')
  expect(f.posts).toHaveLength(0)
})

test(`team known available quota`, async ({ page }, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1000]

  await page.setViewportSize({ width: width!, height: height! })
  const team = await settingsTeamFixture(page)
  team.invitations.splice(0, team.invitations.length)
  const f = { assignment: assigned('GROWTH'), seatUsed: 4 }
  await page.route('**/api/v1/organization/tariff', (route) =>
    route.fulfill({
      json: {
        required: false,
        assignment: f.assignment,
        locationUsed: 1,
        locationLimit: 2,
        sourceUsed: 0,
        sourceLimit: 4,
        seatUsed: f.seatUsed,
        seatLimit: 5,
      },
    }),
  )
  await page.goto('/settings/team')
  await page.getByRole('button', { name: 'Пригласить участника', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Пригласить участника', exact: true })
  await dialog.getByLabel('Заметка · необязательно').fill('Для нового коллеги')
  await dialog.getByRole('heading', { name: 'Пригласить участника', exact: true }).click()
  const quota = dialog.getByTestId('invite-quota')
  await expect(quota).toContainText('Growth · Занято 4 из 5 мест')
  await expect(quota).toContainText('Четыре участника. Действующих приглашений нет.')
  expect(await quota.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgb(231, 240, 235)',
  )
  await expect(
    dialog.getByRole('button', { name: 'Создать приглашение', exact: true }),
  ).toBeEnabled()
  if (width === 1440) {
    const box = (await dialog.boundingBox())!
    expect(box).toMatchObject({ x: 400, y: 120, width: 640, height: 830 })
    expect(await dialog.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('18px')
    expect((await quota.boundingBox())!.y).toBe(199)
  }
  await capture(page, info, `team-form-${width}`)
})
test(`manager waiting buttons`, async ({ page }, info) => {
  const [width, height] = test.info().project.use.isMobile ? [390, 844] : [1440, 1000]

  await page.setViewportSize({ width: width!, height: width === 1440 ? 1016 : height! })
  await mockOwner(page, { role: 'MANAGER', events: 'silent' })
  const writes: string[] = []
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url())
  })
  await page.route('**/api/v1/organization/tariff', (route) =>
    route.fulfill({
      json: {
        required: true,
        assignment: null,
        locationUsed: 1,
        locationLimit: null,
        sourceUsed: 3,
        sourceLimit: null,
        seatUsed: 3,
        seatLimit: null,
      },
    }),
  )
  await page.goto('/onboarding/plan')
  await expect(
    page.getByRole('heading', { name: 'Ожидаем решения владельца', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Проверить снова', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Сменить компанию', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Проверить снова', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Проверить снова', exact: true })).toBeEnabled()
  await expect(
    page.getByRole('heading', { name: 'Ожидаем решения владельца', exact: true }),
  ).toBeVisible()
  expect(writes).toEqual([])
  await expect(page.getByRole('button', { name: 'Сменить компанию', exact: true })).toHaveCSS(
    'border-color',
    'rgb(116, 130, 152)',
  )
  await expect(page.getByRole('button', { name: 'Выйти', exact: true })).toHaveCSS(
    'border-color',
    'rgb(116, 130, 152)',
  )
  await capture(page, info, `manager-wait-${width}`)
})

test('settings return CTA names the integration caller and preserves assignment without POST', async ({
  page,
}) => {
  const f = await fixture(page, assigned())
  await page.goto('/settings/tariff?from=integrations')
  await expect(page.getByRole('radio', { name: 'Start', exact: true })).toBeChecked()
  await page.getByRole('button', { name: 'Вернуться к подключениям', exact: true }).click()
  await expect(page).toHaveURL(/\/integrations$/)
  expect(f.posts).toHaveLength(0)
  expect(f.assignment).toMatchObject({
    tariffId: 'START',
    termsVersion: '2026-11-18.r8',
    revision: 4,
  })
})

for (const [section, from, lists] of [
  ['company', 'locations', ['locations']],
  ['team', 'team', ['organization/members', 'organization/invitations']],
] as const) {
  test(`settings ${section} can open required tariff selection when protected lists fail`, async ({
    page,
  }) => {
    const f = await fixture(page)
    for (const list of lists)
      await page.route(`**/api/v1/${list}`, (route) =>
        route.fulfill({
          status: 409,
          json: { error: { code: 'TARIFF_SELECTION_REQUIRED', message: '' } },
        }),
      )

    await page.goto(`/settings/${section}`)
    const choose = page.locator(`main a[href="/settings/tariff?from=${from}"]`).first()
    await expect(choose).toBeVisible()
    await expect(choose).toHaveAccessibleName(/тариф/i)
    await choose.click()
    await expect(page).toHaveURL(new RegExp(`/settings/tariff[?]from=${from}$`))
    await page.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/settings/${section}$`))
    expect(f.posts).toEqual([])
  })
}

test('settings Company keeps the tariff entrance with free capacity', async ({ page }) => {
  await fixture(page, assigned('GROWTH'))
  await page.goto('/settings/company')
  await expect(
    page
      .getByRole('region', { name: 'Лимит точек', exact: true })
      .getByRole('link', { name: 'Сравнить тарифы', exact: true }),
  ).toHaveAttribute('href', '/settings/tariff?from=locations')
  await expect(page.getByRole('button', { name: 'Добавить точку', exact: true })).toBeEnabled()
})
