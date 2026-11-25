import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { settingsTeamFixture, teamMember, teamInvitation } from './fixtures/settings-team'
import { mockOwner, TENANT_ID, keepEventStreamOpen } from './fixtures/api'
import { openSettings, settingsFixture } from './fixtures/settings-company'

const dir = process.env.SETTINGS_LAYOUT_ARTIFACT_DIR
const stamp = '2026-03-11T08:45:00Z'
async function tariff(page: Page, id: 'PRO' | 'GROWTH', seatUsed = 5) {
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
        locationUsed: id === 'PRO' ? 3 : 1,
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
async function capture(page: Page, project: string, width: number, screen: string) {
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
        clock: stamp,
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
    await expect(page.getByRole('button', { name: 'Изменить точку', exact: true })).toHaveCount(5)
    const companyCompare = page
      .getByRole('link', { name: 'Сравнить тарифы', exact: true })
      .filter({ visible: true })
      .first()
    if (width === 1440) {
      const badge = await companyCompare.boundingBox()
      const title = await page
        .getByRole('heading', { name: 'Компания и график', exact: true })
        .boundingBox()
      expect(badge!.x).toBeCloseTo(885, 0)
      expect(badge!.width).toBeCloseTo(510, 0)
      expect(badge!.height).toBeCloseTo(82, 0)
      expect(badge!.y).toBeLessThan(title!.y + title!.height)
    }
    const addPoint = page.getByRole('button', { name: 'Добавить точку', exact: true }).first()
    if (width === 1440) await expect(addPoint).toBeDisabled()
    else {
      await addPoint.click()
      await expect(page.getByRole('dialog', { name: 'Добавить точку', exact: true })).toHaveCount(0)
    }
    if (width === 1440) {
      const counter = page.getByRole('button', { name: 'Лимит точек', exact: true })
      await expect(counter).toHaveText('3 из 3')
      expect((await counter.boundingBox())!.x).toBeCloseTo(458, 0)
      await counter.focus()
      await expect(counter).toBeFocused()
      await expect(counter).toHaveCSS('outline-style', 'solid')
      await expect(counter).toHaveCSS('outline-width', '2px')
      const reason = page.getByRole('tooltip')
      await expect(reason).toHaveText(
        'Достигнут лимит точек. Чтобы добавить точку, выберите другой тариф.',
      )
      await expect(reason).toBeVisible()
      expect(await counter.getAttribute('aria-describedby')).toBe(await reason.getAttribute('id'))
      await page.keyboard.press('Escape')
      await expect(reason).toHaveCount(0)
      await page.getByRole('heading', { name: 'Компания', exact: true }).click()
      const firstPoint = page
        .getByRole('list', { name: 'Список точек' })
        .getByRole('listitem')
        .first()
      expect((await firstPoint.boundingBox())!.y).toBeCloseTo(654, 0)
      await counter.hover()
      await expect(page.getByRole('tooltip')).toBeVisible()
      await page.getByRole('heading', { name: 'Компания', exact: true }).hover()
      await expect(page.getByRole('tooltip')).toHaveCount(0)
    } else {
      await expect(page.getByRole('button', { name: 'Лимит точек', exact: true })).toHaveCount(0)
      await expect(page.getByText('Достигнут лимит точек', { exact: true })).toBeVisible()
    }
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
    if (width === 1440)
      await expect(
        page
          .locator('header span')
          .filter({ hasText: /^Мастерская Ритм · Growth · Занято 5 из 5 мест/ }),
      ).toBeVisible()
    else {
      await expect(
        page.locator('header').getByText('Мастерская Ритм · Управление командой', { exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('region', { name: 'Места команды' })).toContainText(
        'Места 5 из 5',
      )
    }
    const members = page.getByRole('list', { name: 'Участники компании' })
    await expect(members.getByRole('listitem')).toHaveCount(4)
    await expect(
      page.getByText('Последний владелец. Сначала назначьте ещё одного владельца.', {
        exact: true,
      }),
    ).toBeVisible()
    const invites = page.getByRole('list', { name: 'Приглашения', exact: true })
    await expect(invites.getByRole('listitem')).toHaveCount(3)
    if (width === 1440) {
      await expect(
        invites.getByText(
          'Менеджер · Ожидает · создано 11 марта, 11:45 · действует до 18 марта, 11:45',
          { exact: true },
        ),
      ).toBeVisible()
      await expect(
        invites.getByText('Истекло · создано 1 марта, 09:00 · срок закончился 8 марта, 09:00', {
          exact: true,
        }),
      ).toBeVisible()
      await expect(
        invites.getByText('Отозвано · создано 8 марта, 10:00 · отозвано 9 марта, 14:00', {
          exact: true,
        }),
      ).toBeVisible()
      const memberCard = page.getByRole('region', { name: 'Участники с доступом', exact: true })
      const memberBox = (await memberCard.boundingBox())!
      expect(Math.abs(memberBox.y - 262)).toBeLessThanOrEqual(2)
      expect(Math.abs(memberBox.height - 456)).toBeLessThanOrEqual(2)
      const card = page.getByRole('region', { name: 'Приглашения', exact: true })
      expect(Math.abs((await card.boundingBox())!.y - 784)).toBeLessThanOrEqual(2)
      expect((await card.boundingBox())!.height).toBeLessThan(200)
      const email = members.getByText(team.members[1]!.email, { exact: true })
      expect((await email.boundingBox())!.height).toBeLessThanOrEqual(1)
    }
    await fit(page)
    await capture(page, info.project.name, width, 'I.five')
    const teamCompare = page
      .getByRole('link', { name: 'Сравнить тарифы', exact: true })
      .filter({ visible: true })
      .first()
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
