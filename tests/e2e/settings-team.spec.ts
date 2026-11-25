import { expect, test } from '@playwright/test'
import { settingsTeamFixture, TEAM_CODE } from './fixtures/settings-team'
import { TENANT_ID } from './fixtures/api'
test('R54 invitation201 preserves one-time code after GET failure and clipboard denial', async ({
  page,
}) => {
  const fixture = await settingsTeamFixture(page)
  try {
    await page.goto('/settings/team')
    await page.getByRole('button', { name: 'Пригласить участника', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[value=OWNER]').check()
    await dialog.locator('textarea').fill('Для нового коллеги')
    fixture.failures.set('invitations', { status: 500, code: 'INTERNAL_ERROR' })
    await dialog.getByRole('button', { name: 'Создать приглашение', exact: true }).click()
    await expect(dialog.getByTestId('invitation-code')).toHaveText(TEAM_CODE)
    await expect(dialog.getByText('Список приглашений не обновлён', { exact: true })).toBeVisible()
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('denied')) },
      }),
    )
    await dialog.getByRole('button', { name: 'Скопировать код', exact: true }).click()
    await expect(dialog.getByText('Не удалось скопировать код', { exact: true })).toBeVisible()
    expect(fixture.writes()).toHaveLength(1)
    expect(fixture.writes()[0]).toMatchObject({
      endpoint: 'create',
      tenant: TENANT_ID,
      body: { role: 'OWNER', note: 'Для нового коллеги' },
    })
    await dialog.getByRole('button', { name: 'Готово', exact: true }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: 'Не удалось обновить команду' }),
    ).toBeVisible()
    await expect(page.getByText(TEAM_CODE, { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Пригласить участника', exact: true }).click()
    await expect(dialog.getByTestId('invitation-code')).toHaveCount(0)
  } finally {
    fixture.dispose()
  }
})
test('R54 unchanged role and cancel send nothing; role/revoke require confirmation', async ({
  page,
}) => {
  const fixture = await settingsTeamFixture(page)
  try {
    await page.goto('/settings/team')
    await page.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Сохранить роль', exact: true })).toBeDisabled()
    await dialog.locator('input[value=OWNER]').check()
    expect(fixture.writes()).toHaveLength(0)
    await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
    expect(fixture.writes()).toHaveLength(0)
    await page.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true }).click()
    await dialog.getByRole('button', { name: 'Отозвать доступ...', exact: true }).click()
    await expect(dialog.getByText(/История действий/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Отозвать доступ', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Без доступа', exact: true })).toBeVisible()
    expect(fixture.writes()).toHaveLength(1)
    expect(fixture.members[1]!.status).toBe('DISABLED')
  } finally {
    fixture.dispose()
  }
})
test('R54 editing a saved role clears success and uses ACK baseline when the list GET failed', async ({
  page,
}) => {
  const fixture = await settingsTeamFixture(page)
  try {
    await page.goto('/settings/team')
    await page.getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[value=OWNER]').check()
    fixture.failures.set('members', { status: 500, code: 'INTERNAL_ERROR' })
    // The ACK baseline is checked after failed list reconciliation has actually
    // finished (the query performs its two ordinary retries). Interception
    // latency is not part of the subsequent unchanged UI assertion timeout.
    const failedReconciliation = () => {
      let failedReads = 0
      return page
        .waitForResponse(
          (response) =>
            response.request().method() === 'GET' &&
            new URL(response.url()).pathname === '/api/v1/organization/members' &&
            response.status() === 500 &&
            ++failedReads === 3,
        )
        .then(async (response) => {
          expect(await response.finished()).toBeNull()
          expect(failedReads).toBe(3)
        })
    }
    const firstReconciliation = failedReconciliation()
    await dialog.getByRole('button', { name: 'Сохранить роль', exact: true }).click()
    await firstReconciliation
    await expect(dialog.getByRole('status')).toContainText('Роль изменена')
    expect(fixture.writes()).toHaveLength(1)
    await dialog.locator('input[value=MANAGER]').check()
    await expect(dialog.getByRole('status')).toHaveCount(0)
    const save = dialog.getByRole('button', { name: 'Сохранить роль', exact: true })
    await expect(save).toBeEnabled()
    expect(fixture.writes()).toHaveLength(1)
    const secondReconciliation = failedReconciliation()
    await save.click()
    await secondReconciliation
    await expect(dialog.getByRole('status')).toContainText('Роль изменена')
    expect(fixture.writes().map((call) => call.body)).toEqual([
      { role: 'OWNER' },
      { role: 'MANAGER' },
    ])
    await dialog.getByRole('button', { name: 'Готово', exact: true }).click()
    await expect(
      page
        .getByRole('region', { name: 'Участники с доступом' })
        .getByRole('listitem')
        .filter({ hasText: 'Анна Смирнова' }),
    ).toContainText('Менеджер')
    expect(fixture.writes()).toHaveLength(2)
  } finally {
    fixture.dispose()
  }
})
test('R54 manager direct URL never fetches team lists', async ({ page }) => {
  const fixture = await settingsTeamFixture(page, { manager: true })
  try {
    await page.goto('/settings/team')
    await expect(page.getByText('Раздел доступен владельцу', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Команда и доступ', exact: true })).toBeVisible()
    expect(fixture.calls).toHaveLength(0)
    for (const name of ['Команда', 'Аналитика', 'Интеграции'])
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Пригласить участника', exact: true }),
    ).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Изменить доступ:/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Перейти в Radar', exact: true }).click()
    await expect(page).toHaveURL(/\/radar$/)
    expect(fixture.calls).toHaveLength(0)
  } finally {
    fixture.dispose()
  }
})

for (const resource of ['приглашения', 'участника'] as const) {
  test(`отзыв ${resource} при полной квоте снова открывает приглашения`, async ({ page }) => {
    const fixture = await settingsTeamFixture(page, { seatLimit: 5 })
    try {
      await page.goto('/settings/team')
      const quota = page.getByRole('region', { name: 'Места команды', exact: true })
      const invite = page.getByRole('button', { name: 'Пригласить участника', exact: true })
      await expect(quota).toContainText('Занято 5 из 5 мест')
      await expect(quota.getByRole('link', { name: 'Сравнить тарифы', exact: true })).toBeVisible()
      await expect(invite).toBeDisabled()
      const dialog = page.getByRole('dialog')
      if (resource === 'приглашения') {
        await page
          .getByRole('button', { name: 'Отозвать приглашение: Для менеджера вечерней смены' })
          .click()
        await dialog.getByRole('button', { name: 'Отозвать приглашение', exact: true }).click()
      } else {
        await page
          .getByRole('button', { name: 'Изменить доступ: Анна Смирнова', exact: true })
          .click()
        await dialog.getByRole('button', { name: 'Отозвать доступ...', exact: true }).click()
        await dialog.getByRole('button', { name: 'Отозвать доступ', exact: true }).click()
      }
      await expect(quota).toContainText('Занято 4 из 5 мест')
      await expect(invite).toBeEnabled()
      const deletion = resource === 'приглашения' ? 'revokeInvitation' : 'revokeMember'
      expect(fixture.writes().map((call) => call.endpoint)).toEqual([deletion])
      const writeAt = fixture.calls.findIndex((call) => call.endpoint === deletion)
      expect(fixture.calls.slice(writeAt + 1)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ endpoint: 'tariff', tenant: TENANT_ID }),
        ]),
      )
    } finally {
      fixture.dispose()
    }
  })
}

test('409 сохраняет черновик и блокирует отправку до свободного места', async ({ page }) => {
  const fixture = await settingsTeamFixture(page, { seatLimit: 5 })
  fixture.setSeatUsed(4)
  try {
    await page.goto('/settings/team')
    await page.getByRole('button', { name: 'Пригласить участника', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[value=OWNER]').check()
    await dialog.locator('textarea').fill('Черновик')
    const submit = dialog.getByRole('button', { name: 'Создать приглашение', exact: true })
    await expect(submit).toBeEnabled()
    fixture.hold('create')
    const sent = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/invitations'),
    )
    await submit.click()
    await sent
    fixture.setSeatUsed(5)
    fixture.failures.set('create', { status: 409, code: 'TARIFF_STRUCTURE_LIMIT' })
    fixture.release('create')
    await expect(dialog).toContainText('Место заняли до создания приглашения')
    await expect(dialog.getByTestId('invite-quota')).toContainText('Занято 5 из 5 мест')
    await expect(dialog.locator('textarea')).toHaveValue('Черновик')
    await expect(dialog.locator('input[value=OWNER]')).toBeChecked()
    await expect(submit).toBeDisabled()
    await dialog.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit())
    expect(fixture.writes()).toHaveLength(1)
  } finally {
    fixture.dispose()
  }
})
