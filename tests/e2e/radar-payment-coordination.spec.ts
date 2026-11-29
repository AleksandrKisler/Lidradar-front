import { expect, test, type Page } from '@playwright/test'
import { mockOwner, OPPORTUNITY_ID, RISK_ID } from './fixtures/api'

const paymentApi = `**/api/v1/opportunities/${OPPORTUNITY_ID}/revenue`

function payment(page: Page) {
  return page.getByRole('dialog', {
    name: /^(Подтвердить оплату|Подтверждение оплаты|Сверка оплаты)$/,
  })
}

async function openPayment(page: Page) {
  await page.getByRole('button', { name: 'Подтвердить оплату', exact: true }).click()
  return payment(page)
}

async function preparePayment(page: Page) {
  const dialog = await openPayment(page)
  await dialog.getByRole('radio', { name: /Связь неизвестна/ }).check()
  await dialog.getByLabel('Я подтверждаю, что оплата получена').check()
  return dialog.getByRole('button', { name: /Подтвердить 31.*000 ₽/ })
}

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>((release) => {
    resolve = release
  })
  return { promise, resolve }
}

test('Radar D6: две вкладки не записывают вторую оплату, конфликт переживает reload', async ({
  page,
  context,
}) => {
  const second = await context.newPage()
  let requests = 0
  const response = gate()
  const request = gate()
  try {
    for (const tab of [page, second]) {
      await mockOwner(tab)
      await tab.route(paymentApi, async (route) => {
        requests += 1
        request.resolve()
        await response.promise
        await route.fulfill({
          status: 409,
          json: { error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Conflict', traceId: 'e2e' } },
        })
      })
      await tab.goto(`/risks/${RISK_ID}`)
    }
    expect(await page.evaluate(() => !!navigator.locks)).toBe(true)

    const firstSubmit = await preparePayment(page)
    const secondSubmit = await preparePayment(second)
    await firstSubmit.click()
    await request.promise
    await secondSubmit.click()
    await expect(payment(second).getByText('Оплата проверяется в другой вкладке')).toBeVisible()
    expect(requests).toBe(1)

    response.resolve()
    await expect(payment(page).getByText('Данные отправки отличаются')).toBeVisible()
    await secondSubmit.click()
    await expect(payment(second).getByText('Данные отправки отличаются')).toBeVisible()
    expect(requests).toBe(1)

    await second.reload()
    const restored = await openPayment(second)
    await expect(restored.getByText('Данные отправки отличаются')).toBeVisible()
    await expect(restored.getByRole('heading', { name: 'Сверка оплаты' })).toBeVisible()
    await expect(restored).toContainText('31 000 ₽ · Связь неизвестна')
    await expect(restored.getByRole('textbox', { name: 'Сумма оплаты' })).toHaveCount(0)
    await expect(restored.getByRole('button', { name: 'Повторить отправку' })).toHaveCount(0)
    await restored.getByRole('button', { name: 'Указать результат сверки' }).click()
    await restored.getByRole('button', { name: 'Оплата уже учтена' }).click()
    await expect(restored).toBeHidden()
    expect(requests).toBe(1)
  } finally {
    response.resolve()
    await second.close()
  }
})

test('Radar D6: после потери ответа и reload повторяет тот же ключ и тело', async ({ page }) => {
  await mockOwner(page)
  const requests: { key?: string; body: string | null }[] = []
  await page.route(paymentApi, async (route) => {
    requests.push({
      key: route.request().headers()['idempotency-key'],
      body: route.request().postData(),
    })
    if (requests.length === 1) return route.abort('connectionfailed')
    return route.fallback()
  })
  await page.goto(`/risks/${RISK_ID}`)
  await (await preparePayment(page)).click()
  await expect(payment(page).getByText('Результат неизвестен')).toBeVisible()
  await page.reload()
  const restored = await openPayment(page)
  await restored.getByRole('button', { name: 'Повторить отправку' }).click()
  await expect(restored.getByText('Оплата подтверждена')).toBeVisible()
  expect(requests).toHaveLength(2)
  expect(requests[0]?.key).toBeTruthy()
  expect(requests[1]).toEqual(requests[0])
})
