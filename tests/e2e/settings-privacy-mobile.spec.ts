/** US-M14-01/02/04/07 mobile: layout and input evidence over the existing synthetic API. */
import { expect, test, type Page } from '@playwright/test'
import {
  openPrivacyDialog,
  privacyDialog,
  refreshPrivacy,
  settingsPrivacyFixture,
} from './fixtures/settings-privacy'

test.use({ viewport: { width: 390, height: 844 } })

const heading = (page: Page) =>
  page.getByRole('heading', { name: 'Данные и конфиденциальность', exact: true })

async function ready(page: Page, loading = false) {
  await page.goto('/settings/privacy')
  await expect(heading(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  if (!loading) await expect(page.getByTestId('consent-status')).not.toHaveText('Загружаем…')
}

for (const kind of ['grant', 'revoke'] as const) {
  test(`mobile ${kind}: pending model survives desktop/mobile resize with one command and no close`, async ({
    page,
  }) => {
    const fixture = await settingsPrivacyFixture(page, {
      initial: kind === 'grant' ? 'never' : 'active',
    })
    fixture.hold(kind)
    try {
      await ready(page)
      const dialog = await openPrivacyDialog(page, kind)
      await dialog
        .getByRole('button', { name: kind === 'grant' ? 'Дать согласие' : 'Отозвать', exact: true })
        .click()
      await expect.poll(() => fixture.writes(kind).length).toBe(1)
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 844 })
        await expect(privacyDialog(page)).toHaveCount(1)
        await expect(dialog.locator('button[aria-busy="true"]')).toBeDisabled()
        await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeDisabled()
        await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeDisabled()
        await page.keyboard.press('Escape')
        await expect(dialog).toBeVisible()
        expect(fixture.writes(kind)).toHaveLength(1)
      }
      fixture.release(kind)
      await expect(dialog).toHaveCount(0)
      expect(fixture.writes(kind)).toHaveLength(1)
    } finally {
      fixture.dispose()
    }
  })
}

test.describe('mobile touch and reduced motion', () => {
  test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
})

test.describe('mobile320 CSS reflow with DSF2, not native browser zoom', () => {
  test.use({ viewport: { width: 320, height: 422 }, deviceScaleFactor: 2 })
})

for (const kind of ['grant', 'revoke'] as const) {
  test(`shared consent background read ${kind}: confirmation availability follows its guard`, async ({
    page,
  }) => {
    const width = test.info().project.use.isMobile ? 390 : 1280

    await page.setViewportSize({ width, height: 720 })
    const fixture = await settingsPrivacyFixture(page, {
      initial: kind === 'grant' ? 'never' : 'active',
    })
    try {
      await ready(page)
      const dialog = await openPrivacyDialog(page, kind)
      const confirmation = dialog.getByRole('button', {
        name: kind === 'grant' ? 'Дать согласие' : 'Отозвать',
        exact: true,
      })
      await expect(confirmation).toBeEnabled()
      const reads = fixture.calls.filter((call) => call.endpoint === 'read').length
      fixture.hold('read')
      await refreshPrivacy(page)
      await expect
        .poll(() => fixture.calls.filter((call) => call.endpoint === 'read').length)
        .toBeGreaterThan(reads)
      // A background refresh blocks the command even though the dialog remains open.
      // Its primary action must express that guard rather than silently drop a click.
      await expect(confirmation).toBeDisabled()
      await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeEnabled()
      await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeEnabled()
      expect(fixture.writes()).toEqual([])
      fixture.release('read')
      await expect(confirmation).toBeEnabled()
      await confirmation.click()
      await expect(dialog).toHaveCount(0)
      expect(fixture.writes(kind)).toHaveLength(1)
      expect(fixture.writes(kind)[0]!.method).toBe(kind === 'grant' ? 'POST' : 'DELETE')
      await expect(page.getByTestId('consent-status')).toHaveText(
        kind === 'grant' ? '✓ Действует' : 'Не дано',
      )
    } finally {
      fixture.dispose()
    }
  })
}
