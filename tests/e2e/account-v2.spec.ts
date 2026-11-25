import { expect, test, type Page } from '@playwright/test'
import type { components } from '../../src/shared/api/generated/schema'
import { keepEventStreamOpen, mockOwner, TENANT_ID } from './fixtures/api'

const USER_ID = '01990000-0000-7000-8000-000000000101'
const termsVersion = '2026-11-18.r8'
const plans = ['START', 'GROWTH', 'PRO'].map((id) => ({
  id,
  termsVersion,
  status: 'BETA',
  currency: 'RUB',
  monthlyPriceMinor: 99000,
  conversationThreshold: 500,
  messageThreshold: 6000,
  locationLimit: id === 'PRO' ? 3 : 1,
  sourceLimit: 2,
  seatLimit: 2,
}))
type Tariff = components['schemas']['OrganizationTariff']
const knownPeriod = {
  status: 'KNOWN',
  endsAt: '2027-04-14T21:00:00Z',
  timeZone: 'Europe/Moscow',
  expired: false,
} satisfies Tariff['freeAccess']
const startAssignment = {
  tenantId: TENANT_ID,
  tariffId: 'START',
  termsVersion,
  revision: 4,
  selectedBy: USER_ID,
  selectedAt: '2026-11-23T10:00:00Z',
} satisfies Tariff['assignment']

async function accountFixture(page: Page, role: 'OWNER' | 'MANAGER' | null = 'OWNER') {
  await page.route('**/api/v1/**', (route) => route.abort('blockedbyclient'))
  await mockOwner(page, { events: 'silent' })
  await keepEventStreamOpen(page)
  const identity = {
    canCreateOrganization: true,
    memberships: role ? [{ tenantId: TENANT_ID, organizationName: 'Detail Lab', role }] : [],
    user: {
      id: USER_ID,
      email: 'maria.belova@example.test',
      displayName: 'Мария Белова',
      status: 'ACTIVE',
      createdAt: '2026-11-23T10:00:00Z',
      updatedAt: '2026-11-23T10:00:00Z',
      emailVerifiedAt: null,
      deletionDueAt: null,
    },
  }
  const fixture = {
    posts: [] as components['schemas']['SelectTariff'][],
    reads: [] as (string | undefined)[],
    failedReadAfterPost: false,
    denyRead: false,
    profileUnavailable: false,
    lostPost: false,
    freeAccess: knownPeriod as Tariff['freeAccess'],
    assignment: startAssignment as Tariff['assignment'],
    locationUsed: 0,
    required: false,
  }
  await page.route('**/api/v1/auth/me', (route) =>
    fixture.profileUnavailable
      ? route.fulfill({ status: 503, json: { error: { code: 'INTERNAL_ERROR' } } })
      : route.fulfill({ json: identity }),
  )
  await page.route('**/api/v1/organization/tariffs', (route) =>
    route.fulfill({ json: { items: plans } }),
  )
  await page.route('**/api/v1/organization/tariff', (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as (typeof fixture.posts)[number]
      fixture.posts.push(body)
      fixture.assignment = {
        ...startAssignment,
        tariffId: body.tariffId,
        termsVersion: body.termsVersion,
        revision: body.expectedRevision + 1,
      }
      return fixture.lostPost ? route.abort('failed') : route.fulfill({ json: fixture.assignment })
    }
    fixture.reads.push(route.request().headers()['x-tenant-id'])
    if (fixture.denyRead)
      return route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN' } } })
    if (fixture.failedReadAfterPost && fixture.posts.length)
      return route.fulfill({ status: 503, json: { error: { code: 'INTERNAL_ERROR' } } })
    return route.fulfill({
      json: {
        required: fixture.required,
        assignment: fixture.assignment,
        locationUsed: fixture.locationUsed,
        locationLimit:
          plans.find((plan) => plan.id === fixture.assignment?.tariffId)?.locationLimit ?? null,
        sourceUsed: 0,
        sourceLimit: 2,
        seatUsed: 1,
        seatLimit: 2,
        freeAccess: fixture.freeAccess,
      },
    })
  })
  return fixture
}

test.use({ locale: 'ru-RU', timezoneId: 'Europe/Moscow', reducedMotion: 'reduce' })

for (const [width, height] of [
  [1440, 1000],
  [834, 960],
  [390, 844],
] as const) {
  for (const role of ['OWNER', 'MANAGER', null] as const) {
    test(`Account V2 ${width} ${role ?? 'personal'}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      const fixture = await accountFixture(page, role)
      await page.clock.setFixedTime(new Date('2026-11-25T11:30:00Z'))
      await page.goto('/settings/account')
      await expect(page).toHaveURL(/\/account$/)
      await expect(page.getByRole('heading', { name: 'Аккаунт', exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Назад', exact: true })).toHaveAttribute(
        'href',
        '/workspaces',
      )
      await expect(page.getByRole('heading', { name: 'Смена пароля' })).toBeVisible()
      await expect(page.getByTestId('export-account-open')).toBeVisible()
      await expect(page.getByTestId('deletion-open')).toBeVisible()
      if (role) {
        await expect(page.getByRole('heading', { name: 'Detail Lab' })).toBeVisible()
        await expect(
          page.getByText('Бесплатный период закончится 15 апреля 2027 в 00:00.'),
        ).toBeVisible()
        expect(fixture.reads).toEqual([TENANT_ID])
      } else {
        await expect(page.getByText('Текущий тариф')).toHaveCount(0)
        expect(fixture.reads).toEqual([])
      }
      const tariffLink = page.getByRole('link', { name: 'Сменить тариф', exact: true })
      if (role === 'OWNER') await expect(tariffLink).toBeVisible()
      else await expect(tariffLink).toHaveCount(0)
      expect(fixture.posts).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const evidence = process.env.ACCOUNT_V2_EVIDENCE_DIR
      if (evidence) {
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({
          path: `${evidence}/account-${width}-${role ?? 'personal'}.png`,
          fullPage: true,
        })
      }
    })
  }
}

for (const [width, height, footerGap] of [
  [1440, 1000, 62],
  [834, 1194, 32],
  [390, 844, 24],
] as const) {
  test(`Из аккаунта: оболочка и отступы тарифов на ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const fixture = await accountFixture(page)
    fixture.assignment = { ...startAssignment, tariffId: 'PRO' }
    fixture.locationUsed = 2
    await page.goto('/account')
    await page.getByRole('link', { name: 'Сменить тариф' }).click()
    await expect(page).toHaveURL(/\/settings\/tariff\?from=account$/)
    await expect(page.locator('.package-shell main')).toBeVisible()
    const logo = page
      .locator('aside, header')
      .getByText('LidRadar', { exact: true })
      .filter({ visible: true })
    await expect(logo).toBeVisible()
    await expect(logo.locator('img')).toHaveAttribute('src', /\/package-brand(?:-[\w-]+)?\.svg$/)

    const panel = page.getByTestId('tariff-state-panel')
    const cancel = page.getByRole('button', { name: 'Отмена', exact: true })
    const evidence = process.env.ACCOUNT_V2_EVIDENCE_DIR
    await expect(panel).toContainText('Pro на прежних условиях')
    await expect(cancel).toBeVisible()
    const panelBottom = await panel.evaluate((element) => element.getBoundingClientRect().bottom)
    expect((await cancel.boundingBox())!.y - panelBottom).toBeGreaterThanOrEqual(footerGap - 1)
    if (evidence)
      await page.screenshot({ path: `${evidence}/tariff-${width}-retained.png`, fullPage: true })

    await page.getByRole('radio', { name: 'Growth', exact: true }).check()
    const help = page.getByRole('button', { name: 'Подробнее о тарифах' })
    await expect(panel).toContainText('Вы выбрали Growth')
    await expect(page.getByRole('button', { name: 'Переход недоступен' })).toBeDisabled()
    await expect(help).toBeVisible()
    const helpBottom = await help.evaluate((element) => element.getBoundingClientRect().bottom)
    expect((await cancel.boundingBox())!.y - helpBottom).toBeGreaterThanOrEqual(footerGap - 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (evidence)
      await page.screenshot({ path: `${evidence}/tariff-${width}-blocked.png`, fullPage: true })

    await cancel.click()
    await expect(page).toHaveURL(/\/account$/)
    expect(fixture.posts).toHaveLength(0)
  })
}

test('после принятого POST повторяет только чтение и возвращается к исходному разделу', async ({
  page,
}) => {
  const fixture = await accountFixture(page)
  fixture.failedReadAfterPost = true
  await page.goto('/radar?severity=CRITICAL')
  await page
    .getByRole('link', { name: /^Аккаунт(?:\s*→)?$/ })
    .filter({ visible: true })
    .first()
    .click()
  await expect(page.getByRole('link', { name: 'Назад', exact: true })).toHaveAttribute(
    'href',
    '/radar?severity=CRITICAL',
  )
  await page.getByRole('link', { name: 'Сменить тариф' }).click()
  await expect(page).toHaveURL(/\/settings\/tariff\?from=account$/)
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  await page.getByRole('button', { name: 'Подтвердить Growth', exact: true }).click()
  await expect(page.getByTestId('tariff-accepted-read-error')).toBeVisible()
  expect(fixture.posts).toHaveLength(1)
  fixture.failedReadAfterPost = false
  await page
    .getByTestId('tariff-accepted-read-error')
    .getByRole('button', { name: 'Повторить' })
    .click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByText('Growth', { exact: true })).toBeVisible()
  expect(fixture.posts).toHaveLength(1)
  await page.getByRole('link', { name: 'Назад', exact: true }).click()
  await expect(page).toHaveURL(/\/radar\?severity=CRITICAL$/)
})

test('проверка совпавшего назначения и reload не подтверждают потерянную команду', async ({
  page,
}) => {
  const fixture = await accountFixture(page)
  fixture.lostPost = true
  await page.goto('/account')
  await page.getByRole('link', { name: 'Сменить тариф' }).click()
  await page.getByRole('radio', { name: 'Growth', exact: true }).check()
  await page.getByRole('button', { name: 'Подтвердить Growth', exact: true }).click()
  await page.getByRole('button', { name: 'Проверить назначение', exact: true }).click()
  await expect(
    page.getByText('Сейчас действует Growth. Ответ на исходную команду не получен.'),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/tariff\?from=account$/)
  await page.reload()
  await expect(page.getByText('Действующий тариф — Growth.')).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Подтвердить|Повторить подтверждение/ }),
  ).toHaveCount(0)
  expect(fixture.posts).toHaveLength(1)
})

test('локальная ошибка срока сохраняет назначение, а 403 скрывает данные компании', async ({
  page,
}) => {
  const fixture = await accountFixture(page)
  fixture.freeAccess = { status: 'UNAVAILABLE' }
  await page.goto('/account')
  await expect(page.getByText('Не удалось загрузить дату окончания')).toBeVisible()
  await expect(page.getByText('Start', { exact: true })).toBeVisible()
  fixture.freeAccess = { ...knownPeriod, expired: true }
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(page.getByText('Бесплатный период закончился 15 апреля 2027 в 00:00.')).toBeVisible()
  fixture.freeAccess = { status: 'NONE' }
  await page.reload()
  await expect(page.getByText('Start', { exact: true })).toBeVisible()
  await expect(page.getByText(/Бесплатный период|Дата окончания/)).toHaveCount(0)
  fixture.freeAccess = undefined
  await page.reload()
  await expect(page.getByText('Дата окончания бесплатного периода пока недоступна.')).toBeVisible()
  fixture.denyRead = true
  fixture.profileUnavailable = true
  // Revalidate the active query on reconnect while preserving the existing session.
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Доступ к компании изменился')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Detail Lab' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Сменить тариф' })).toHaveCount(0)
  await expect(page.getByTestId('export-account-open')).toBeVisible()
  expect(fixture.reads.every((tenant) => tenant === TENANT_ID)).toBe(true)
})

const unavailableDate = 'Дата окончания бесплатного периода пока недоступна.'
const unassignedPeriods = [
  { name: 'UNKNOWN', freeAccess: { status: 'UNKNOWN' }, copy: unavailableDate },
  { name: 'старый ответ', freeAccess: undefined, copy: unavailableDate },
  {
    name: 'KNOWN',
    freeAccess: knownPeriod,
    copy: 'Бесплатный период закончится 15 апреля 2027 в 00:00.',
  },
  { name: 'NONE', freeAccess: { status: 'NONE' }, copy: null },
] satisfies { name: string; freeAccess: Tariff['freeAccess']; copy: string | null }[]

for (const { name, freeAccess, copy } of unassignedPeriods) {
  test(`срок до назначения тарифа · ${name}`, async ({ page }) => {
    const fixture = await accountFixture(page)
    fixture.assignment = null
    fixture.required = true
    fixture.freeAccess = freeAccess
    await page.goto('/account')
    await expect(page.getByText('Тариф не выбран', { exact: true })).toBeVisible()
    await expect(
      page.getByText('Выберите тариф, чтобы продолжить настройку компании.'),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Выбрать тариф', exact: true })).toBeVisible()
    if (copy) await expect(page.getByText(copy, { exact: true })).toBeVisible()
    else await expect(page.getByText(/Бесплатный период|Дата окончания/)).toHaveCount(0)
    expect(fixture.reads).toEqual([TENANT_ID])
    expect(fixture.posts).toEqual([])
  })
}

test('менеджер видит одновременно подсказку о выборе владельцем и неизвестный срок', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const fixture = await accountFixture(page, 'MANAGER')
  fixture.assignment = null
  fixture.freeAccess = { status: 'UNKNOWN' }
  await page.goto('/account')
  await expect(page.getByText('Тариф не выбран', { exact: true })).toBeVisible()
  await expect(page.getByText('Тариф выбирает владелец компании.')).toBeVisible()
  await expect(page.getByText(unavailableDate, { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Выбрать тариф', exact: true })).toHaveCount(0)
  expect(fixture.reads).toEqual([TENANT_ID])
  expect(fixture.posts).toEqual([])
})

test('отмена сравнения возвращает в аккаунт и сохраняет черновик шага мастера', async ({
  page,
}) => {
  const fixture = await accountFixture(page)
  await page.goto('/onboarding/company')
  await page.getByLabel('Название компании').fill('Черновик названия')
  await page.getByTestId('account-link').click()
  await page.getByRole('link', { name: 'Сменить тариф' }).click()
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(page).toHaveURL(/\/account$/)
  await page.getByRole('link', { name: 'Назад', exact: true }).click()
  await expect(page).toHaveURL(/\/onboarding\/company$/)
  await expect(page.getByLabel('Название компании')).toHaveValue('Черновик названия')
  expect(fixture.posts).toEqual([])
})

test('аккаунт не открывает сравнение менеджеру, который пришёл по прямой ссылке', async ({
  page,
}) => {
  const fixture = await accountFixture(page, 'MANAGER')
  await page.goto('/settings/tariff?from=account')
  await expect(page).toHaveURL(/\/workspaces$/)
  await expect(page.getByRole('radio', { name: 'Start', exact: true })).toHaveCount(0)
  expect(fixture.posts).toEqual([])
  expect(fixture.reads).toEqual([])
})

async function captureVisualFix(page: Page, name: string): Promise<void> {
  const directory = process.env.ACCOUNT_V2_VISUAL_FIX_EVIDENCE_DIR
  if (!directory) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${directory}/${name}.png` })
}

for (const [width, height] of [
  [1440, 1000],
  [834, 1194],
  [390, 844],
] as const) {
  test(`VR-01 · пустые поля подтверждения на ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await accountFixture(page)
    await page.goto('/account')

    for (const [triggerId, title, state] of [
      ['export-account-open', 'Скачать мои данные', 's06'],
      ['deletion-open', 'Удалить аккаунт?', 's07'],
    ] as const) {
      const trigger = page.getByTestId(triggerId)
      await trigger.click()
      const dialog = page.getByRole('dialog', { name: title, exact: true })
      const field = dialog.getByLabel('Текущий пароль', { exact: true })
      const show = dialog.getByRole('button', { name: 'Показать пароль', exact: true })
      const eye = show.locator('img')
      await expect(field).toBeFocused()
      await expect(field).toHaveValue('')
      await expect(field).toHaveAttribute('type', 'password')
      await expect(show).toHaveAttribute('aria-pressed', 'false')
      await expect(eye).toBeVisible()
      await expect(eye).toHaveJSProperty('naturalWidth', 20)
      await expect(eye).toHaveCSS('width', '20px')
      await expect(eye).toHaveCSS('height', '20px')
      await captureVisualFix(page, `${state}-confirm-${width}`)

      await field.press('Tab')
      await expect(show).toBeFocused()
      await show.press('Enter')
      const hide = dialog.getByRole('button', { name: 'Скрыть пароль', exact: true })
      await expect(hide).toHaveAttribute('aria-pressed', 'true')
      await expect(hide.locator('svg')).toBeVisible()
      await expect(hide.locator('use')).toHaveAttribute('href', /#visibility-off$/)
      await expect(field).toHaveAttribute('type', 'text')
      await field.fill('test-password')
      await field.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(trigger).toBeFocused()

      await trigger.click()
      await expect(field).toBeFocused()
      await expect(field).toHaveValue('')
      await expect(field).toHaveAttribute('type', 'password')
      await expect(show).toHaveAttribute('aria-pressed', 'false')
      await expect(eye).toBeVisible()
      await expect(eye).toHaveJSProperty('naturalWidth', 20)
      await field.press('Escape')
      await expect(dialog).toBeHidden()
    }
  })

  test(`VR-02 · оформление и Retry-After на ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await accountFixture(page)
    let posts = 0
    await page.route('**/api/v1/auth/email/verification', (route) => {
      expect(route.request().method()).toBe('POST')
      posts++
      return posts === 1
        ? route.fulfill({
            status: 429,
            headers: { 'Retry-After': '480' },
            json: { error: { code: 'RATE_LIMITED' } },
          })
        : route.fulfill({ status: 204 })
    })
    await page.clock.install({ time: new Date('2026-11-25T11:30:00Z') })
    await page.goto('/account')
    const resend = page.getByRole('button', { name: 'Отправить письмо ещё раз', exact: true })
    await expect(resend).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await resend.click()

    const timer = page.getByRole('button', { name: /^Повторить через / })
    await expect(timer).toHaveText('Повторить через 8 мин')
    await expect(timer).toBeDisabled()
    await expect(timer).toHaveCSS('background-color', 'rgb(243, 245, 249)')
    await expect(timer).toHaveCSS('color', 'rgb(32, 43, 62)')
    await expect(timer).toHaveCSS('opacity', '1')
    await expect(timer).toHaveCSS('border-radius', '20px')
    await expect(timer).toHaveCSS('height', width === 1440 ? '46px' : '40px')
    const limit = page.getByRole('alert').filter({ hasText: 'Лимит отправки писем' })
    const warning = limit.locator('.account-limit-icon')
    await expect(warning).toBeVisible()
    await expect(warning).toHaveCSS('mask-image', /url\(/)
    await expect(warning).toHaveCSS('width', '20px')
    await expect(warning).toHaveCSS('height', '20px')
    await captureVisualFix(page, `s04-limit-${width}`)

    await timer.dispatchEvent('click')
    await page.clock.fastForward(450_000)
    await expect(timer).toBeDisabled()
    expect(posts).toBe(1)
    await page.clock.fastForward(31_000)
    await expect(resend).toBeEnabled()
    await page.mouse.move(0, 0)
    await expect(resend).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await resend.click()
    await expect(page.getByText('Письмо отправлено', { exact: true })).toBeVisible()
    expect(posts).toBe(2)
  })
}
