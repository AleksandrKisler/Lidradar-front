import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { settingsTeamFixture, teamMember, teamInvitation } from './fixtures/settings-team'
import { mockOwner, TENANT_ID, keepEventStreamOpen } from './fixtures/api'
import { openSettings, settingsFixture } from './fixtures/settings-company'
import { settingsNotificationsFixture } from './fixtures/settings-notifications'
import { settingsPrivacyFixture } from './fixtures/settings-privacy'
import { settingsServicesFixture } from './fixtures/settings-services'

const dir = process.env.SETTINGS_LAYOUT_ARTIFACT_DIR
const stamp = '2026-03-11T08:45:00Z'
async function tariff(
  page: Page,
  id: 'PRO' | 'GROWTH',
  seatUsed = 5,
  locationUsed = id === 'PRO' ? 3 : 1,
) {
  const plans = [
    { id: 'START', monthlyPriceMinor: 99000, sourceLimit: 2, locationLimit: 1, seatLimit: 2 },
    { id: 'GROWTH', monthlyPriceMinor: 199000, sourceLimit: 4, locationLimit: 2, seatLimit: 5 },
    { id: 'PRO', monthlyPriceMinor: 349000, sourceLimit: 8, locationLimit: 3, seatLimit: 10 },
  ].map((p) => ({
    ...p,
    status: 'BETA',
    termsVersion: '2026-11-18.r8',
    currency: 'RUB',
    conversationThreshold: 1000,
    messageThreshold: 20000,
  }))
  await page.route('**/api/v1/organization/tariffs', (r) => r.fulfill({ json: { items: plans } }))
  await page.route('**/api/v1/organization/tariff', (r) =>
    r.fulfill({
      json: {
        required: false,
        assignment: {
          tenantId: TENANT_ID,
          tariffId: id,
          termsVersion: '2026-11-18.r8',
          revision: 1,
        },
        locationUsed,
        locationLimit: id === 'PRO' ? 3 : 2,
        sourceUsed: 2,
        sourceLimit: id === 'PRO' ? 8 : 4,
        seatUsed,
        seatLimit: id === 'PRO' ? 10 : 5,
      },
    }),
  )
}
async function profile(page: Page, name: string, organizationName: string) {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '01990000-0000-7000-8000-000000000101',
          displayName: name,
          email: 'demo@example.test',
          status: 'ACTIVE',
          emailVerifiedAt: stamp,
          createdAt: stamp,
          updatedAt: stamp,
          deletionDueAt: null,
        },
        memberships: [{ tenantId: TENANT_ID, organizationName, role: 'OWNER' }],
        canCreateOrganization: false,
      },
    }),
  )
}
async function fit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}
async function capture(page: Page, project: string, width: number, screen: string, clock = stamp) {
  if (!dir) return
  await page.evaluate(() => document.fonts.ready)
  await mkdir(`${dir}/${project}`, { recursive: true })
  const name = `${dir}/${project}/${screen}-${width}`
  await page.screenshot({ path: `${name}.png`, fullPage: true, animations: 'disabled' })
  await writeFile(
    `${name}.json`,
    JSON.stringify(
      {
        viewport: page.viewportSize(),
        browser: page.context().browser()?.version(),
        project,
        screen,
        clock,
        ...(await page.evaluate(() => ({
          deviceScaleFactor: devicePixelRatio,
          locale: navigator.language,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }))),
        synthetic: true,
      },
      null,
      2,
    ),
  )
}
for (const width of [1440, 834, 390])
  test(`F08 layout and preserved compare origins ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 834 ? 1194 : 1324 })
    await page.clock.setFixedTime(new Date(stamp))
    const mutations: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/api/') && !['GET', 'OPTIONS'].includes(request.method()))
        mutations.push(request.method() + ' ' + new URL(request.url()).pathname)
    })
    await mockOwner(page, { events: 'silent' })
    await keepEventStreamOpen(page)
    await tariff(page, 'PRO')
    await page.route('**/api/v1/organization', (r) =>
      r.fulfill({
        json: {
          id: TENANT_ID,
          name: 'Блик',
          defaultTimezone: 'Europe/Moscow',
          defaultCurrency: 'RUB',
          status: 'ACTIVE',
        },
      }),
    )
    const days = Array.from({ length: 7 }, (_, i) =>
      i === 6
        ? { weekday: 7, closed: true }
        : {
            weekday: i + 1,
            closed: false,
            opensAt: i === 5 ? '10:00' : '09:00',
            closesAt: i === 5 ? '18:00' : '20:00',
          },
    )
    await page.route('**/api/v1/locations', (r) =>
      r.fulfill({
        json: {
          items: [
            'Студия на Тверской',
            'Арбат',
            'Студия в Хамовниках',
            'Студия в Сокольниках',
            'Студия профессионального детейлинга и комплексного ухода за автомобилями',
          ].map((name, i) => ({
            id: `01990000-0000-7000-8000-00000000020${i + 1}`,
            name,
            active: i < 3,
            timezone: 'Europe/Moscow',
            businessHours: days,
            responseThresholdMinutes: 45,
            agreementThresholdMinutes: 120,
            createdAt: stamp,
            updatedAt: stamp,
          })),
        },
      }),
    )
    await profile(page, 'Мария Владелец', 'Блик')
    await page.goto('/settings/company')
    await expect(
      page.getByRole('heading', { name: 'Компания и график', exact: true }),
    ).toBeVisible()
    const points = page.getByRole('list', { name: 'Список точек' })
    await expect(points.getByRole('listitem')).toHaveCount(5)
    await expect(page.getByRole('button', { name: 'Изменить точку', exact: true })).toHaveCount(1)
    const locationQuota = page.getByRole('region', { name: 'Лимит точек', exact: true })
    await expect(locationQuota).toContainText('3 из 3')
    await expect(locationQuota).toContainText('Для новой точки выберите другой тариф.')
    const companyCompare = locationQuota.getByRole('link', { name: 'Сравнить тарифы', exact: true })
    await expect(companyCompare).toBeVisible()
    await expect(page.getByRole('button', { name: 'Добавить точку', exact: true })).toBeDisabled()
    await expect(page.getByRole('dialog', { name: 'Добавить точку', exact: true })).toHaveCount(0)
    await fit(page)
    await capture(page, info.project.name, width, 'P.settings')
    await companyCompare.click()
    await expect(page).toHaveURL(/settings\/tariff\?from=locations/)
    await page.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(page).toHaveURL(/settings\/company$/)

    const team = await settingsTeamFixture(page)
    await keepEventStreamOpen(page)
    await page.clock.setFixedTime(new Date(stamp))
    team.members.splice(
      0,
      team.members.length,
      ...['Алексей Миронов', 'Ирина Белова', 'Михаил Орлов', 'Анна Соколова'].map((name, i) =>
        teamMember(i + 1, name, i === 0 ? 'OWNER' : 'MANAGER'),
      ),
    )
    const expired = teamInvitation(2, 'EXPIRED'),
      revoked = teamInvitation(3, 'REVOKED'),
      pending = teamInvitation(1)
    expired.createdAt = '2026-03-01T06:00:00Z'
    expired.expiresAt = '2026-03-08T06:00:00Z'
    revoked.createdAt = '2026-03-08T07:00:00Z'
    revoked.revokedAt = '2026-03-09T11:00:00Z'
    pending.createdAt = stamp
    pending.expiresAt = '2026-03-18T08:45:00Z'
    team.invitations.splice(0, team.invitations.length, pending, expired, revoked)
    team.invitations.forEach((item) => (item.note = null))
    await tariff(page, 'GROWTH')
    await page.route('**/api/v1/organization', (r) =>
      r.fulfill({
        json: {
          id: TENANT_ID,
          name: 'Мастерская Ритм',
          defaultTimezone: 'Europe/Moscow',
          defaultCurrency: 'RUB',
          status: 'ACTIVE',
        },
      }),
    )
    await profile(page, 'Алексей Миронов', 'Мастерская Ритм')
    await page.goto('/settings/team')
    await expect(page.getByRole('heading', { name: 'Команда и доступ', exact: true })).toBeVisible()
    const seatQuota = page.getByRole('region', { name: 'Места команды', exact: true })
    await expect(seatQuota).toContainText('5 из 5')
    await expect(seatQuota).toContainText(/4 участник/)
    await expect(seatQuota).toContainText(/1 действующ.* приглашен/)
    await expect(
      page.getByRole('button', { name: 'Пригласить участника', exact: true }),
    ).toBeDisabled()
    const members = page.getByRole('list', { name: 'Участники компании' })
    await expect(members.getByRole('listitem')).toHaveCount(4)
    await expect(page.getByText(/Вы — единственный владелец/)).toBeVisible()
    await expect(members.getByText(team.members[1]!.email, { exact: true })).toBeVisible()
    const invites = page.getByRole('list', { name: 'Приглашения', exact: true })
    await expect(invites.getByRole('listitem')).toHaveCount(3)
    await expect(invites.getByText('Ожидает', { exact: true })).toBeVisible()
    await expect(invites.getByText('Истекло', { exact: true })).toBeVisible()
    await expect(invites.getByText('Отозвано', { exact: true })).toBeVisible()
    await expect(invites).toContainText('18 марта')
    await expect(invites).toContainText('8 марта')
    await expect(invites).toContainText('9 марта')
    await fit(page)
    await capture(page, info.project.name, width, 'I.five')
    const teamCompare = seatQuota.getByRole('link', { name: 'Сравнить тарифы', exact: true })
    await teamCompare.focus()
    await teamCompare.click()
    await expect(page).toHaveURL(/settings\/tariff\?from=team/)
    await page.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(page).toHaveURL(/settings\/team$/)
    expect(mutations).toEqual([])
    expect(team.calls.every((call) => call.method === 'GET')).toBe(true)
    team.dispose()
    const manager = await settingsTeamFixture(page, { manager: true })
    await page.reload()
    await expect(
      page.getByRole('heading', { name: 'Раздел доступен владельцу', exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Пригласить участника', exact: true }),
    ).toHaveCount(0)
    expect(manager.calls).toEqual([])
    expect(mutations).toEqual([])
    await fit(page)
    manager.dispose()
  })

test('phone section picker preserves the draft on cancelled navigation and restores focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const fixture = await settingsFixture(page)
  try {
    await openSettings(page)
    const selector = page.locator('button#settings-section')
    const menu = page.getByRole('dialog', { name: 'Разделы настроек', exact: true })
    await expect(selector).toHaveAccessibleName(/Компания и график/)
    await selector.click()
    await expect(menu.getByRole('link')).toHaveCount(5)
    await expect(menu.getByRole('link', { name: 'Аккаунт', exact: true })).toHaveCount(0)
    await menu.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await expect(menu).toHaveCount(0)
    await expect(selector).toBeFocused()
    await selector.click()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(selector).toBeFocused()

    const openingTime = page.locator('input[name=opens-1]')
    await openingTime.fill('10:00')
    await selector.click()
    await menu.getByRole('link', { name: 'Услуги', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: 'Сохранить изменения графика?', exact: true })
    await expect(menu).toHaveCount(0)
    await confirm.getByRole('button', { name: 'К редактированию', exact: true }).click()
    await expect(page).toHaveURL(/\/settings\/company$/)
    await expect(openingTime).toHaveValue('10:00')
    await expect(selector).toBeFocused()

    await selector.click()
    await menu.getByRole('link', { name: 'Услуги', exact: true }).click()
    await confirm.getByRole('button', { name: 'Продолжить без сохранения', exact: true }).click()
    await expect(page).toHaveURL(/\/settings\/services$/)
    await expect(page.getByRole('heading', { level: 2, name: /^Услуги/ })).toBeFocused()
    expect(fixture.writes()).toEqual([])
    await fit(page)
  } finally {
    fixture.dispose()
  }
})

const referenceClock = '2026-11-23T11:30:00Z'
const referenceScenes = [
  {
    name: 'company',
    path: '/settings/company',
    ready: 'График точки «Центр»',
    prepare: async (page: Page) => {
      const f = await settingsFixture(page, { sessionName: 'Студия «Блик»', traceId: '' })
      f.locations[0]!.name = 'Центр'
      f.locations[1]!.name = 'Арбат'
      f.locations[0]!.businessHours = Array.from({ length: 7 }, (_, i) =>
        i === 6
          ? { weekday: 7, closed: true }
          : {
              weekday: i + 1,
              closed: false,
              opensAt: i === 5 ? '10:00' : '09:00',
              closesAt: i === 5 ? '18:00' : '20:00',
            },
      )
      await tariff(page, 'GROWTH', 5, 2)
      return f
    },
  },
  {
    name: 'services',
    path: '/settings/services',
    ready: 'Услуги и цены',
    prepare: (page: Page) =>
      settingsServicesFixture(page, { visual: true, sessionName: 'Студия «Блик»' }),
  },
  {
    name: 'notifications',
    path: '/settings/notifications',
    ready: 'Куда приходят уведомления',
    prepare: settingsNotificationsFixture,
  },
  {
    name: 'team',
    path: '/settings/team',
    ready: 'Участники с доступом',
    prepare: (page: Page) => settingsTeamFixture(page, { seatLimit: 5 }),
  },
  {
    name: 'data',
    path: '/settings/privacy',
    ready: 'Копия данных компании',
    prepare: settingsPrivacyFixture,
  },
] as const
test.describe('visual evidence for the approved Settings V2', () => {
  test.use({ locale: 'ru-RU', timezoneId: 'Europe/Moscow', reducedMotion: 'reduce' })
  for (const { width, height } of [
    { width: 1440, height: 1000 },
    { width: 834, height: 1194 },
    { width: 390, height: 844 },
  ]) {
    for (const scene of referenceScenes) {
      test(`capture Settings V2 ${scene.name} at ${width}px`, async ({ page }, info) => {
        test.skip(!dir || info.project.name !== 'chromium', 'Dedicated evidence capture only')
        await page.setViewportSize({ width, height })
        const fixture = await scene.prepare(page)
        try {
          await keepEventStreamOpen(page)
          await page.clock.setFixedTime(new Date(referenceClock))
          await page.goto(scene.path)
          await expect(
            page.getByRole('heading', { name: 'Настройки', exact: true, level: 1 }),
          ).toBeVisible()
          await expect(page.getByRole('heading', { name: scene.ready, exact: true })).toBeVisible()
          await expect(page.locator('a[href^="/account"]')).toHaveCount(0)
          if (scene.name === 'company') {
            await expect(page.getByRole('region', { name: 'Лимит точек' })).toContainText('2 из 2')
            const workday = page.getByRole('checkbox', { name: 'Понедельник' })
            await expect(workday).toBeChecked()
            await expect(workday).toHaveCSS('appearance', 'none')
            await expect(workday).toHaveCSS('border-radius', '8px')
          }
          if (scene.name === 'services')
            await expect(
              page.getByRole('button', { name: 'Полное название услуги «Химчистка салона»' }),
            ).toBeVisible()
          if (scene.name === 'notifications')
            await expect(
              page.getByRole('table', { name: 'Настройки по типам рисков' }),
            ).toBeVisible()
          if (scene.name === 'team') {
            await expect(page.getByRole('region', { name: 'Места команды' })).toContainText(
              '5 из 5',
            )
            const activeMembers = page.getByRole('region', { name: 'Участники с доступом' })
            await expect(
              activeMembers.locator('ul[aria-label="Участники компании"] + p'),
            ).toContainText('Вы — единственный владелец')
            if (width === 390) {
              await page.evaluate(() => document.fonts.ready)
              const email = activeMembers.getByText(
                'alexandra.konstantinova.volkova@example.test',
                {
                  exact: true,
                },
              )
              await expect(email).toBeVisible()
              await expect(email).toHaveCSS('font-size', '14px')
              expect((await email.boundingBox())!.height).toBe(22)
            }
          }
          await fit(page)
          await capture(page, info.project.name, width, scene.name, referenceClock)
          if (scene.name === 'company' && width === 390) {
            await page.locator('button#settings-section').click()
            await expect(page.getByRole('dialog', { name: 'Разделы настроек' })).toBeVisible()
            await capture(page, info.project.name, width, 'section-menu', referenceClock)
          }
        } finally {
          fixture.dispose()
        }
      })
    }
  }
})
