import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { routes } from '@/app/router/routes'
import { fetchMe, useSessionStore } from '@/entities/session'
import { PlanPage } from '@/pages/onboarding'

vi.mock('@/entities/session/api/auth-api', () => ({ fetchMe: vi.fn(), logout: vi.fn() }))
const user = {
  id: 'u',
  email: 'u@example.test',
  displayName: 'Owner',
  status: 'ACTIVE' as const,
  emailVerifiedAt: null,
  deletionDueAt: null,
  createdAt: '2026-11-23T00:00:00Z',
  updatedAt: '2026-11-23T00:00:00Z',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await flushPromises()
}
const plans = ['START', 'GROWTH', 'PRO'].map((id, index) => ({
  id,
  termsVersion: `terms-${id}`,
  monthlyPriceMinor: [99000, 199000, 349000][index],
  sourceLimit: [2, 4, 8][index],
  messageThreshold: [6000, 20000, 40000][index],
  locationLimit: index + 1,
  currency: 'RUB',
  seatLimit: [2, 5, 10][index],
}))
const button = (wrapper: ReturnType<typeof mount>, label: string) =>
  wrapper.findAll('button').find((item) => item.text() === label)!

describe('шаг 2 V2: подтверждение бесплатных условий тарифа', () => {
  const cleanup: (() => void)[] = []
  let posts: { body: unknown; key: string | null }[]
  let respond: () => Promise<Response>
  let assignment: unknown
  let required: boolean
  let currentRead: (() => Promise<Response>) | null
  let catalogPlans: typeof plans
  let usage: { sourceUsed: number; locationUsed: number; seatUsed: number }
  beforeEach(async () => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.mocked(fetchMe).mockResolvedValue({
      user,
      memberships: [{ tenantId: 't1', organizationName: 'Студия', role: 'OWNER' }],
      canCreateOrganization: false,
    })
    await useSessionStore().bootstrap()
    posts = []
    catalogPlans = plans.map((item) => ({ ...item }))
    usage = { sourceUsed: 0, locationUsed: 0, seatUsed: 1 }
    assignment = null
    required = true
    currentRead = null
    respond = async () => {
      assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
      return json(assignment)
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname
        if (request.method === 'POST') {
          posts.push({
            body: await request.clone().json(),
            key: request.headers.get('Idempotency-Key'),
          })
          return respond()
        }
        if (path.endsWith('/tariffs')) return json({ items: catalogPlans })
        if (path.endsWith('/tariff'))
          return currentRead
            ? currentRead()
            : json({
                required,
                assignment,
                sourceLimit: 2,
                locationLimit: 1,
                seatLimit: 1,
                ...usage,
              })
        if (path.endsWith('/onboarding')) return json({ steps: [], facts: {} })
        return json({
          id: 't1',
          name: 'Студия',
          defaultTimezone: 'Europe/Moscow',
          defaultCurrency: 'RUB',
        })
      }),
    )
  })
  afterEach(() => {
    cleanup.splice(0).forEach((fn) => fn())
    vi.unstubAllGlobals()
  })
  async function open(path = '/onboarding/plan', withLayout = false) {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push(path)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const host = document.createElement('div')
    document.body.append(host)
    const wrapper = mount(withLayout ? RouterView : PlanPage, {
      attachTo: host,
      global: { plugins: [router, [VueQueryPlugin, { queryClient: client }]] },
    })
    cleanup.push(() => {
      wrapper.unmount()
      host.remove()
      client.clear()
    })
    await settle()
    return { wrapper, router }
  }
  it.each(['assigned', 'required', 'legacy', 'error', 'pending'] as const)(
    'мобильная шапка использует то же подтверждённое состояние %s, что отмена формы',
    async (state) => {
      if (state === 'assigned')
        assignment = { tariffId: 'START', termsVersion: 'terms-START', revision: 4 }
      if (state === 'legacy') required = false
      if (state === 'error')
        currentRead = async () => json({ error: { code: 'UNAVAILABLE', message: 'retry' } }, 503)
      if (state === 'pending') currentRead = () => new Promise<Response>(() => {})
      const { wrapper } = await open('/onboarding/plan?from=locations', true)
      const destination =
        state === 'assigned' || state === 'legacy' ? '/onboarding/location' : '/onboarding/company'
      await vi.waitFor(() =>
        expect(wrapper.get('a[aria-label="Назад"]').attributes('href')).toBe(destination),
      )
      expect(posts).toHaveLength(0)
    },
  )
  it('без выбранного тарифа подтверждение недоступно; цены и объёмы берёт из каталога', async () => {
    const { wrapper } = await open()
    expect(button(wrapper, 'Подтвердить тариф').attributes('disabled')).toBeDefined()
    expect(wrapper.text().replace(/\s/g, ' ')).toContain('20 000')
    expect(wrapper.text()).toContain('0 ₽')
    await wrapper.get('input[value="GROWTH"]').setValue()
    expect(wrapper.text()).toContain('только с вашего отдельного согласия')
    expect(posts).toHaveLength(0)
  })
  it('обязательный первый выбор не пропускается подставленным from=locations', async () => {
    const { wrapper, router } = await open('/onboarding/plan?from=locations')
    await button(wrapper, 'Отмена').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-company'))
    expect(posts).toHaveLength(0)
    expect(assignment).toBeNull()
  })
  it('отмена сравнения назначенного тарифа возвращает к Точкам без записи', async () => {
    assignment = { tariffId: 'START', termsVersion: 'terms-START', revision: 4 }
    const { wrapper, router } = await open('/onboarding/plan?from=locations')
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Отмена').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(0)
    expect(assignment).toMatchObject({ tariffId: 'START', revision: 4 })
  })
  it('legacy-организация без обязательного назначения возвращается к Точкам', async () => {
    required = false
    const { wrapper, router } = await open('/onboarding/plan?from=locations')
    await button(wrapper, 'Отмена').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(0)
  })
  it.each(['error', 'pending'] as const)(
    'не считает неизвестное состояние %s разрешением пройти первый выбор',
    async (state) => {
      currentRead =
        state === 'error'
          ? async () => json({ error: { code: 'UNAVAILABLE', message: 'retry' } }, 503)
          : () => new Promise<Response>(() => {})
      const { wrapper, router } = await open('/onboarding/plan?from=locations')
      await button(wrapper, 'Отмена').trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-company'))
      expect(posts).toHaveLength(0)
    },
  )
  it('двойное подтверждение отправляет одну revision/terms и ведёт на точку', async () => {
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    const confirm = button(wrapper, 'Подтвердить Growth')
    await Promise.all([confirm.trigger('click'), confirm.trigger('click')])
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(1)
    expect(posts[0]!.body).toEqual({
      tariffId: 'GROWTH',
      termsVersion: 'terms-GROWTH',
      expectedRevision: 0,
    })
    expect(posts[0]!.key).toEqual(expect.any(String))
  })
  it('потеря ответа блокирует новую запись и сверяет подтверждённый тариф чтением', async () => {
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    expect(posts).toHaveLength(1)
    expect(wrapper.findAll('button').some((item) => item.text() === 'Подтвердить Growth')).toBe(
      false,
    )
    expect(wrapper.text()).toContain('Результат пока неизвестен')
    expect(wrapper.get('[data-testid=tariff-state-panel]').text()).toContain('terms-GROWTH')
    expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined()
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
    await button(wrapper, 'Проверить назначение').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(1)
  })
  it('ручной повтор неизвестной команды сохраняет тело и Idempotency-Key', async () => {
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    respond = async () => {
      assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
      return json(assignment)
    }
    await button(wrapper, 'Проверить назначение').trigger('click')
    await settle()
    await button(wrapper, 'Повторить подтверждение').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(2)
    expect(posts[1]).toEqual(posts[0])
  })
  it('смена редакции перед записью требует проверить старые и новые условия', async () => {
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    catalogPlans = catalogPlans.map((item) =>
      item.id === 'GROWTH'
        ? { ...item, termsVersion: 'terms-new', monthlyPriceMinor: 299000, locationLimit: 3 }
        : item,
    )
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    expect(posts).toHaveLength(0)
    expect(wrapper.text()).toContain('Условия Growth изменились')
    expect(wrapper.text()).toContain('Было:')
    expect(wrapper.text()).toContain('Стало:')
    expect(wrapper.text()).toContain('terms-new')
    expect(button(wrapper, 'Подтвердить Growth').attributes('disabled')).toBeDefined()
    await button(wrapper, 'Я проверил новые условия').trigger('click')
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts[0]!.body).toMatchObject({ termsVersion: 'terms-new' })
  })
  it('показывает одновременно превышение подключений и мест без расширения прав', async () => {
    usage = { sourceUsed: 3, locationUsed: 1, seatUsed: 3 }
    const { wrapper } = await open()
    await wrapper.get('input[value="START"]').setValue()
    expect(wrapper.text()).toContain('Подключения: занято 3, на Start доступно 2')
    expect(wrapper.text()).toContain('Места команды: занято 3, на Start доступно 2')
    expect(wrapper.text()).toContain('Тариф ещё не назначен')
    expect(wrapper.text()).not.toContain('Действующее назначение')
    expect(wrapper.find('fieldset').exists()).toBe(false)
    await button(wrapper, 'Посмотреть Growth').trigger('click')
    expect(button(wrapper, 'Подтвердить Growth').attributes('disabled')).toBeUndefined()
    expect(posts).toHaveLength(0)
  })
  it('Growth → Start с двумя точками сохраняет действующее назначение', async () => {
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 8 }
    usage = { sourceUsed: 1, locationUsed: 2, seatUsed: 1 }
    const { wrapper } = await open()
    await wrapper.get('input[value="START"]').setValue()
    expect(wrapper.get('[data-testid=tariff-state-panel]').text().replace(/\s+/g, ' ')).toContain(
      'В организации 2 точки, на Start доступна 1.',
    )
    expect(button(wrapper, 'Переход недоступен').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Переход недоступен').find('img').exists()).toBe(false)
    await button(wrapper, 'Переход недоступен').trigger('click')
    expect(posts).toHaveLength(0)
    expect(assignment).toEqual({ tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 8 })
  })
  it('comparison caller меняет только тексты сравнения и сохраняет все причины блокировки', async () => {
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 8 }
    usage = { sourceUsed: 3, locationUsed: 2, seatUsed: 3 }
    const { wrapper } = await open('/onboarding/plan?from=locations')
    expect(wrapper.text()).toContain('Сравнить тарифы')
    expect(wrapper.text()).toContain('Студия · Точки')
    expect(button(wrapper, 'Отмена').exists()).toBe(true)
    await wrapper.get('input[value="START"]').setValue()
    const panel = wrapper.get('[data-testid=tariff-state-panel]')
    expect(panel.text().replace(/\s+/g, ' ')).toContain(
      'В организации 2 точки, на Start доступна 1.',
    )
    expect(panel.text().replace(/\s+/g, ' ')).toContain(
      'Подключения: занято 3, на Start доступно 2.',
    )
    expect(panel.text().replace(/\s+/g, ' ')).toContain(
      'Места команды: занято 3, на Start доступно 2.',
    )
    expect(button(wrapper, 'Переход недоступен').attributes('disabled')).toBeDefined()
    expect(posts).toHaveLength(0)
    await wrapper.get('input[value="GROWTH"]').setValue()
    expect(button(wrapper, 'К точке и графику').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).not.toContain('Переход недоступен')
  })
  it('перед идемпотентным повтором перечитывает результат и не повторяет уже назначенное', async () => {
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    await button(wrapper, 'Проверить назначение').trigger('click')
    await settle()
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
    await button(wrapper, 'Повторить подтверждение').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(1)
  })
  it('не подменяет показанную revision последней при конкурирующей смене назначения', async () => {
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    assignment = { tariffId: 'PRO', termsVersion: 'terms-PRO', revision: 7 }
    respond = async () => json({ error: { code: 'CONFLICT', message: 'revision changed' } }, 409)
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    expect(posts[0]!.body).toMatchObject({ expectedRevision: 0 })
    expect(assignment).toEqual({ tariffId: 'PRO', termsVersion: 'terms-PRO', revision: 7 })
    expect(router.currentRoute.value.name).toBe('onboarding-plan')
    expect(wrapper.text()).toContain('Не удалось подтвердить тариф')
  })
  it('смена роли после потери ответа очищает команду и запрещает её повтор', async () => {
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    expect(button(wrapper, 'Проверить назначение').exists()).toBe(true)
    useSessionStore().memberships[0]!.role = 'MANAGER'
    await settle()
    expect(wrapper.text()).toContain('Выбор тарифа доступен владельцу')
    expect(wrapper.text()).not.toContain('Повторить подтверждение')
    expect(button(wrapper, 'Подтвердить тариф').attributes('disabled')).toBeDefined()
    expect(posts).toHaveLength(1)
  })
  it('после decline новых условий и повторного compare остаётся current Start без POST', async () => {
    assignment = { tariffId: 'START', termsVersion: 'terms-START', revision: 4 }
    required = false
    const { wrapper, router } = await open('/onboarding/plan?from=locations', true)
    await wrapper.get('input[value="GROWTH"]').setValue()
    catalogPlans = catalogPlans.map((item) => ({ ...item, termsVersion: 'new-terms' }))
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    expect(wrapper.text()).toContain('Условия Growth изменились')
    await button(wrapper, 'Отмена').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    await router.push('/onboarding/plan?from=locations')
    await settle()
    expect(wrapper.get('input[value="START"]').element).toHaveProperty('checked', true)
    expect(wrapper.text()).toContain('Start на прежних условиях')
    expect(assignment).toEqual({ tariffId: 'START', termsVersion: 'terms-START', revision: 4 })
    expect(wrapper.text()).toContain('Предложение Growth')
    expect(button(wrapper, 'К точке и графику').attributes('disabled')).toBeUndefined()
    expect(posts).toHaveLength(0)
  })
  it('first refusal закрывается при смене роли без чужого фокуса и назначения', async () => {
    usage = { sourceUsed: 3, locationUsed: 1, seatUsed: 3 }
    const { wrapper } = await open()
    await wrapper.get('input[value="START"]').setValue()
    await settle()
    expect(wrapper.text()).toContain('Start пока не подходит')
    useSessionStore().memberships[0]!.role = 'MANAGER'
    await settle()
    expect(wrapper.text()).not.toContain('Start пока не подходит')
    expect(wrapper.text()).toContain('Выбор тарифа доступен владельцу')
    expect(posts).toHaveLength(0)
  })
  it('legacy без обязательного назначения не подменяется first-required отказом', async () => {
    required = false
    usage = { sourceUsed: 3, locationUsed: 1, seatUsed: 3 }
    const { wrapper } = await open()
    await wrapper.get('input[value="START"]').setValue()
    await settle()
    expect(wrapper.find('[data-testid=tariff-refusal]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Подключения: 3 из 2')
    expect(button(wrapper, 'Подтвердить Start').attributes('disabled')).toBeDefined()
    expect(posts).toHaveLength(0)
  })
  it('unknown смена с действующим Growth не заменяется blocked UI после роста расхода', async () => {
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-old-GROWTH', revision: 8 }
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper } = await open('/onboarding/plan?from=locations')
    await wrapper.get('input[value="START"]').setValue()
    await button(wrapper, 'Подтвердить Start').trigger('click')
    await settle()
    usage = { sourceUsed: 3, locationUsed: 2, seatUsed: 3 }
    await button(wrapper, 'Проверить назначение').trigger('click')
    await settle()
    expect(wrapper.get('[data-testid=tariff-state-panel]').text()).toContain(
      'Результат пока неизвестен',
    )
    expect(button(wrapper, 'Проверить назначение').exists()).toBe(true)
    expect(wrapper.findAll('button').some((item) => item.text() === 'Переход недоступен')).toBe(
      false,
    )
    expect(assignment).toEqual({
      tariffId: 'GROWTH',
      termsVersion: 'terms-old-GROWTH',
      revision: 8,
    })
    expect(posts).toHaveLength(1)
  })
  it('unknown Start при изменившейся квоте остаётся read-check, не first-required отказом', async () => {
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper } = await open()
    await wrapper.get('input[value="START"]').setValue()
    await button(wrapper, 'Подтвердить Start').trigger('click')
    await settle()
    usage = { sourceUsed: 3, locationUsed: 1, seatUsed: 3 }
    await button(wrapper, 'Проверить назначение').trigger('click')
    await settle()
    expect(wrapper.text()).toContain('Результат пока неизвестен')
    expect(wrapper.find('[data-testid=tariff-refusal]').exists()).toBe(false)
    expect(posts).toHaveLength(1)
  })
})
