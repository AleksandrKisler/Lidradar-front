import { expect, test } from '@playwright/test'
import { keepEventStreamOpen, mockOwner } from './fixtures/api'

for (const width of [1440, 834, 390]) {
  test(`D2 close target and keyboard return ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await mockOwner(page)
    await keepEventStreamOpen(page)
    let writes = 0
    page.on('request', (request) => {
      if (['POST', 'PATCH', 'DELETE'].includes(request.method())) writes += 1
    })
    await page.goto('/onboarding/location')
    const edit = page.getByRole('button', { name: 'Изменить точку «Студия на Тверской»' })
    await edit.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Изменить точку', exact: true })
    await expect(dialog.getByLabel('Название точки')).toBeFocused()
    const close = dialog.getByRole('button', { name: 'Закрыть', exact: true })
    await expect(close).toBeVisible()
    const geometry = await close.evaluate(async (element) => {
      const image = element.querySelector('img')!
      await image.decode()
      const rect = element.getBoundingClientRect()
      const icon = image.getBoundingClientRect()
      const style = getComputedStyle(element)
      return {
        width: rect.width,
        height: rect.height,
        iconWidth: icon.width,
        iconHeight: icon.height,
        background: style.backgroundColor,
        border: style.borderTopWidth,
        padding: style.padding,
      }
    })
    expect(geometry).toMatchObject({
      width: 44,
      height: 44,
      background: 'rgb(255, 255, 255)',
      border: '1px',
      padding: '0px',
    })
    expect(geometry.iconWidth).toBeCloseTo(16.24, 1)
    expect(geometry.iconHeight).toBeCloseTo(16.24, 1)
    await close.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(edit).toBeFocused()
    expect(writes).toBe(0)
  })
}
