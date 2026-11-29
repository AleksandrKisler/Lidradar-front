import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { ApiError, pendingCommandStorageKey } from '@/shared/api'
import { fetchMe, useSessionStore } from '@/entities/session'
import { confirmRevenue } from '@/entities/revenue'
import { ConfirmRevenueDialog, type RevenueEvidence } from '@/features/confirm-revenue'

vi.mock('@/entities/session/api/auth-api', () => ({
  fetchMe: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
}))
vi.mock('@/entities/revenue/api/revenue-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/revenue/api/revenue-api')>()),
  confirmRevenue: vi.fn(),
}))

const evidence: RevenueEvidence = {
  riskId: 'risk-1',
  opportunityId: 'opp-1',
  currency: 'RUB',
  suggestedAmount: '31000.00',
  actions: [
    { id: 'act-2', label: 'Звонок клиенту', createdAt: '2026-09-18T10:20:00Z' },
    { id: 'act-1', label: 'Переход в диалог', createdAt: '2026-09-18T10:01:00Z' },
  ],
  outcome: { id: 'out-1', label: 'Оплатил', createdAt: '2026-09-18T10:30:00Z' },
  timeZone: 'Europe/Moscow',
}

const confirmation = {
  revenue: {
    id: 'rev-1',
    opportunityId: 'opp-1',
    amount: '31000.00',
    currency: 'RUB',
    status: 'CONFIRMED' as const,
    source: 'USER_CONFIRMED' as const,
    confirmedBy: 'user-1',
    confirmedAt: '2026-09-18T12:00:00Z',
  },
  attribution: {
    id: 'att-1',
    revenueEventId: 'rev-1',
    opportunityId: 'opp-1',
    type: 'RECOVERED' as const,
    createdAt: '2026-09-18T12:00:00Z',
  },
}

/** Содержимое диалога живёт в портале: ищем по документу. */
const body = () => new DOMWrapper(document.body)
const dialog = () => body().get('[role="dialog"]')
const paymentStorageKey = pendingCommandStorageKey(
  JSON.stringify(['u', 'tenant-a', 'revenue', 'opp-1']),
)
const button = (label: string) =>
  dialog()
    .findAll('button')
    .find((item) => item.text() === label)!
const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks')

function installLocks() {
  const held = new Set<string>()
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      async request<T>(name: string, _: LockOptions, run: LockGrantedCallback<T>) {
        if (held.has(name)) return run(null)
        held.add(name)
        try {
          return await run({ name, mode: 'exclusive' })
        } finally {
          held.delete(name)
        }
      },
    },
  })
}

async function submitUnknown() {
  await dialog().get('input[value="UNKNOWN"]').setValue(true)
  await dialog().get('input[name="confirmed"]').setValue(true)
  await dialog().get('form').trigger('submit')
  await settle()
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30))
  await flushPromises()
}

async function mountDialog(overrides: Partial<RevenueEvidence> = {}) {
  const wrapper = mount(ConfirmRevenueDialog, {
    props: { evidence: { ...evidence, ...overrides }, open: true },
    global: {
      plugins: [
        [VueQueryPlugin, { queryClient: new QueryClient() }],
        createRouter({
          history: createMemoryHistory(),
          routes: [{ path: '/analytics', name: 'analytics', component: { render: () => null } }],
        }),
      ],
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

describe('ConfirmRevenueDialog', () => {
  beforeEach(async () => {
    installLocks()
    localStorage.clear()
    setActivePinia(createPinia())
    vi.mocked(confirmRevenue).mockReset()
    vi.mocked(fetchMe).mockResolvedValue({
      canCreateOrganization: false,
      user: {
        emailVerifiedAt: null,
        deletionDueAt: null,
        id: 'u',
        email: 'a@b.c',
        displayName: 'A',
        status: 'ACTIVE',
        createdAt: '',
        updatedAt: '',
      },
      memberships: [{ tenantId: 'tenant-a', organizationName: 'A', role: 'OWNER' }],
    })
    await useSessionStore().bootstrap()
  })
  afterEach(() => {
    document.body.innerHTML = ''
    if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks)
    else Reflect.deleteProperty(navigator, 'locks')
  })

  it('подставляет сумму и валюту, оставляя связь пустой при готовой цепочке', async () => {
    const wrapper = await mountDialog()
    expect((dialog().get('input[name="amount"]').element as HTMLInputElement).value).toBe(
      '31000.00',
    )
    expect((dialog().get('select[name="currency"]').element as HTMLSelectElement).value).toBe('RUB')
    const recovered = dialog().get('input[value="RECOVERED"]').element as HTMLInputElement
    expect(recovered.checked).toBe(false)
    expect(dialog().findAll('input[name="attributionType"]:checked')).toHaveLength(0)
    await dialog().get('form').trigger('submit')
    await settle()
    expect(confirmRevenue).not.toHaveBeenCalled()
    expect(dialog().text()).toContain('Выберите связь с риском')
    expect(document.activeElement?.getAttribute('name')).toBe('attributionType')
    expect(recovered.disabled).toBe(false)
    expect(dialog().text()).toContain('риск → звонок клиенту → исход «Оплатил»')
    expect(dialog().text()).toContain('Подтвердить 31\u00a0000\u00a0₽')
    wrapper.unmount()
  })

  it('без действия или исхода возвращённая выручка недоступна', async () => {
    const wrapper = await mountDialog({ outcome: null })
    const recovered = dialog().get('input[value="RECOVERED"]').element as HTMLInputElement
    expect(recovered.disabled).toBe(true)
    expect(recovered.checked).toBe(false)
    expect(dialog().text()).toContain('Сначала запишите действие и исход по этому риску.')
    await dialog().get('form').trigger('submit')
    await settle()
    expect(confirmRevenue).not.toHaveBeenCalled()
    expect(dialog().text()).toContain('Выберите связь с риском')
    wrapper.unmount()
  })

  it('без флажка подтверждения не отправляет, с ним — шлёт цепочку и объявляет успех', async () => {
    vi.mocked(confirmRevenue).mockResolvedValue({ confirmation, replayed: false })
    const wrapper = await mountDialog()
    await dialog().get('input[name="amount"]').setValue('5 000,50')
    await dialog().get('input[value="RECOVERED"]').setValue(true)
    await dialog().get('form').trigger('submit')
    await settle()
    expect(confirmRevenue).not.toHaveBeenCalled()
    expect(dialog().text()).toContain('Подтвердите, что оплата получена')

    await dialog().get('input[name="confirmed"]').setValue(true)
    await dialog().get('form').trigger('submit')
    await settle()
    expect(confirmRevenue).toHaveBeenCalledTimes(1)
    const [tenantId, opportunityId, key, sent] = vi.mocked(confirmRevenue).mock.calls[0]!
    expect(tenantId).toBe('tenant-a')
    expect(opportunityId).toBe('opp-1')
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    expect(sent).toEqual({
      amount: '5000.50',
      currency: 'RUB',
      attributionType: 'RECOVERED',
      riskId: 'risk-1',
      actionId: 'act-2',
      outcomeId: 'out-1',
    })
    expect(dialog().text()).toContain('Оплата подтверждена')
    expect(dialog().text()).toContain('31\u00a0000\u00a0₽ · Возвращённая выручка')
    expect(wrapper.emitted('confirmed')).toHaveLength(1)
    await button('Готово').trigger('click')
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
    wrapper.unmount()
  })

  it('409 для менеджера отправляет к владельцу, а не в недоступную аналитику', async () => {
    vi.mocked(confirmRevenue).mockRejectedValueOnce(
      new ApiError({ httpStatus: 409, code: 'RECOVERED_ALREADY_ATTRIBUTED', traceId: 't' }),
    )
    const session = useSessionStore()
    session.$patch({
      memberships: [{ tenantId: 'tenant-a', organizationName: 'A', role: 'MANAGER' }],
    })
    const wrapper = await mountDialog()
    await dialog().get('input[value="RECOVERED"]').setValue(true)
    await dialog().get('input[name="confirmed"]').setValue(true)
    await dialog().get('form').trigger('submit')
    await settle()
    expect(dialog().text()).toContain('Попросите владельца организации сверить эту сделку и сумму')
    expect(dialog().find('a[href^="/analytics"]').exists()).toBe(false)
    expect(dialog().text()).not.toContain('Подтвердить как обычную оплату')
    expect(confirmRevenue).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('409 требует сверки истории и не предлагает повторить тот же платёж как ORGANIC', async () => {
    vi.mocked(confirmRevenue)
      .mockRejectedValueOnce(
        new ApiError({ httpStatus: 409, code: 'RECOVERED_ALREADY_ATTRIBUTED', traceId: 't' }),
      )
      .mockResolvedValueOnce({
        confirmation: {
          ...confirmation,
          attribution: { ...confirmation.attribution, type: 'ORGANIC' },
        },
        replayed: false,
      })
    const wrapper = await mountDialog()
    await dialog().get('input[value="RECOVERED"]').setValue(true)
    await dialog().get('input[name="confirmed"]').setValue(true)
    await dialog().get('form').trigger('submit')
    await settle()
    expect(dialog().text()).toContain('По сделке уже есть возвращённая выручка')
    expect(dialog().get('h2').text()).toBe('Сверка оплаты')
    expect(dialog().find('input[value="RECOVERED"]').exists()).toBe(false)
    expect(dialog().text()).toContain('31\u00a0000\u00a0₽ · Возвращённая выручка')
    expect(dialog().text()).not.toContain('Подтвердить как обычную оплату')
    expect(dialog().get('a').attributes('href')).toBe('/analytics?tab=payments')
    expect(dialog().text()).toContain('Сделка opp-1')
    expect(dialog().text()).not.toContain('Попросите владельца')
    expect(dialog().find('button[type="submit"]').exists()).toBe(false)
    expect(confirmRevenue).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('устаревший ключ показывает сверку и блокирует новую оплату', async () => {
    vi.mocked(confirmRevenue).mockRejectedValueOnce(
      new ApiError({ httpStatus: 409, code: 'IDEMPOTENCY_KEY_EXPIRED' }),
    )
    const wrapper = await mountDialog()
    await dialog().get('input[value="RECOVERED"]').setValue(true)
    await dialog().get('input[name="confirmed"]').setValue(true)
    await dialog().get('form').trigger('submit')
    await settle()
    expect(dialog().text()).toContain('Срок безопасного повтора истёк')
    expect(dialog().text()).toContain('Сверьте сделку и сумму')
    expect(dialog().text()).not.toContain('Результат неизвестен')
    expect(dialog().find('button[type="submit"]').exists()).toBe(false)
    expect(confirmRevenue).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it.each(['OWNER', 'MANAGER'] as const)(
    'UNKNOWN: точный повтор и квитанция из ответа для %s',
    async (role) => {
      useSessionStore().$patch({
        memberships: [{ tenantId: 'tenant-a', organizationName: 'A', role }],
      })
      const unknownReceipt = {
        ...confirmation,
        revenue: { ...confirmation.revenue, amount: '1500.50', currency: 'USD' },
        attribution: { ...confirmation.attribution, type: 'UNKNOWN' as const },
      }
      vi.mocked(confirmRevenue)
        .mockRejectedValueOnce(ApiError.network(new TypeError('offline')))
        .mockResolvedValueOnce({ confirmation: unknownReceipt, replayed: true })
      const wrapper = await mountDialog()
      await dialog().get('input[value="UNKNOWN"]').setValue(true)
      await dialog().get('input[name="confirmed"]').setValue(true)
      await dialog().get('form').trigger('submit')
      await settle()
      expect(dialog().text()).toContain('Результат неизвестен')
      const retry = dialog()
        .findAll('button')
        .find((button) => button.text() === 'Повторить отправку')!
      await retry.trigger('click')
      await settle()
      expect(vi.mocked(confirmRevenue).mock.calls[1]![2]).toBe(
        vi.mocked(confirmRevenue).mock.calls[0]![2],
      )
      expect(vi.mocked(confirmRevenue).mock.calls[1]![3]).toEqual({
        amount: '31000.00',
        currency: 'RUB',
        attributionType: 'UNKNOWN',
      })
      expect(vi.mocked(confirmRevenue).mock.calls[1]![3]).toEqual(
        vi.mocked(confirmRevenue).mock.calls[0]![3],
      )
      expect(dialog().text()).toContain('уже было сохранено ранее')
      expect(dialog().text()).toContain('Связь неизвестна')
      expect(dialog().text()).toMatch(/1\s*500,50\s*\$/)
      expect(dialog().text()).toContain('Сумма учтена в подтверждённых оплатах')
      expect(dialog().text()).toContain('Возвращённая выручка не изменилась')
      expect(wrapper.emitted('confirmed')).toEqual([[unknownReceipt]])
      wrapper.unmount()
    },
  )

  it.each(['RECOVERED_ALREADY_ATTRIBUTED', 'IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'])(
    'восстанавливает остановленную отправку после повторного открытия (%s)',
    async (code) => {
      vi.mocked(confirmRevenue).mockRejectedValueOnce(new ApiError({ httpStatus: 409, code }))
      const first = await mountDialog()
      await submitUnknown()
      first.unmount()

      const restored = await mountDialog()
      expect(dialog().text()).toContain('31\u00a0000\u00a0₽ · Связь неизвестна')
      expect(dialog().text()).not.toContain('Повторить отправку')
      expect(dialog().find('button[type="submit"]').exists()).toBe(false)
      await button('Указать результат сверки').trigger('click')
      expect(dialog().text()).toContain('Если результат неизвестен, закройте сверку')
      expect(confirmRevenue).toHaveBeenCalledTimes(1)
      await button('Оплата уже учтена').trigger('click')
      await settle()
      expect(restored.emitted('update:open')?.at(-1)).toEqual([false])
      expect(confirmRevenue).toHaveBeenCalledTimes(1)
      expect(JSON.parse(localStorage.getItem(paymentStorageKey)!)).toMatchObject({ attempt: null })
      restored.unmount()
    },
  )

  it('создаёт новый ключ только при отдельной отправке после сверки', async () => {
    vi.mocked(confirmRevenue)
      .mockRejectedValueOnce(new ApiError({ httpStatus: 409, code: 'IDEMPOTENCY_CONFLICT' }))
      .mockResolvedValueOnce({ confirmation, replayed: false })
    const wrapper = await mountDialog()
    await submitUnknown()
    await button('Указать результат сверки').trigger('click')
    await button('Оплата получена и ещё не учтена').trigger('click')
    await settle()
    expect(confirmRevenue).toHaveBeenCalledTimes(1)
    expect(dialog().findAll('input[name="attributionType"]:checked')).toHaveLength(0)
    await submitUnknown()
    expect(confirmRevenue).toHaveBeenCalledTimes(2)
    const [first, second] = vi.mocked(confirmRevenue).mock.calls
    expect(first?.[2]).not.toBe(second?.[2])
    wrapper.unmount()
  })

  it('устаревшая форма не отправляет оплату после завершения другой вкладки', async () => {
    const wrapper = await mountDialog()
    localStorage.setItem(
      paymentStorageKey,
      JSON.stringify({ revision: '41215448-0000-4000-8000-000000000123', attempt: null }),
    )
    await submitUnknown()
    expect(confirmRevenue).not.toHaveBeenCalled()
    expect(dialog().text()).toContain('Состояние отправки изменилось')
    expect(dialog().get('button[type="submit"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('не отправляет при недоступной блокировке или повреждённом журнале', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
    let wrapper = await mountDialog()
    expect(dialog().text()).toContain('Не удалось восстановить отправку')
    await dialog().get('form').trigger('submit')
    wrapper.unmount()

    installLocks()
    localStorage.setItem(paymentStorageKey, '{')
    wrapper = await mountDialog()
    expect(dialog().text()).toContain('Не удалось восстановить отправку')
    await dialog().get('form').trigger('submit')
    expect(confirmRevenue).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('сохраняет исходный ключ v1 после 403 при повторе', async () => {
    const key = '41215448-0000-4000-8000-000000000123'
    const command = { amount: '1500.50', currency: 'RUB', attributionType: 'UNKNOWN' }
    localStorage.setItem(
      paymentStorageKey,
      JSON.stringify({ key, body: command, state: 'submitting' }),
    )
    vi.mocked(confirmRevenue).mockRejectedValueOnce(
      new ApiError({ httpStatus: 403, code: 'FORBIDDEN' }),
    )
    const wrapper = await mountDialog()
    await button('Повторить отправку').trigger('click')
    await settle()
    expect(confirmRevenue).toHaveBeenCalledWith('tenant-a', 'opp-1', key, command)
    expect(JSON.parse(localStorage.getItem(paymentStorageKey)!)).toMatchObject({
      attempt: { key, body: command, state: 'unknown' },
    })
    wrapper.unmount()
  })
})
