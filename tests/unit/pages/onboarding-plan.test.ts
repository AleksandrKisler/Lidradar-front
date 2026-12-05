import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { routes } from '@/app/router/routes'
import { fetchMe, useSessionStore } from '@/entities/session'
import { PlanPage, provideOnboardingState } from '@/pages/onboarding'
import { defineComponent, h } from 'vue'
import type { Schema } from '@/shared/api'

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
const betaPeriod = {
  status: 'KNOWN',
  endsAt: '2027-04-14T19:00:00Z',
  timeZone: 'Asia/Yekaterinburg',
  expired: false,
} as const
const betaDetails = {
  kind: 'CLOSED_BETA',
  betaEndsAt: '2027-03-31T19:00:00Z',
  betaEnded: false,
} as const
const betaFreeUntil = 'Бесплатный доступ по 14 апреля 2027 включительно (Asia/Yekaterinburg).'

describe('шаг 2 V2: подтверждение бесплатных условий тарифа', () => {
  const cleanup: (() => void)[] = []
  let posts: { body: unknown; key: string | null }[]
  let respond: () => Promise<Response>
  let assignment: unknown
  let required: boolean
  let freeAccess: Schema<'OrganizationTariff'>['freeAccess']
  let freeAccessDetails: Schema<'OrganizationTariff'>['freeAccessDetails']
  let tariffReads: number
  let channelReady: boolean
  let currentRead: (() => Promise<Response>) | null
  let readinessRead: ((tenant: string | null) => Promise<Response>) | null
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
    freeAccess = undefined
    freeAccessDetails = undefined
    tariffReads = 0
    channelReady = false
    currentRead = null
    readinessRead = null
    respond = async () => {
      assignment = { tenantId: 't1', tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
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
        if (path.endsWith('/tariff')) {
          tariffReads++
          return currentRead
            ? currentRead()
            : json({
                required,
                assignment: request.headers.get('X-Tenant-ID') === 't2' ? null : assignment,
                sourceLimit: 2,
                locationLimit: 1,
                seatLimit: 1,
                ...usage,
                freeAccess,
                freeAccessDetails,
              })
        }
        if (path.endsWith('/onboarding'))
          return (
            readinessRead?.(request.headers.get('X-Tenant-ID')) ??
            json({
              complete: false,
              nextStep: required && !assignment ? 'TARIFF' : channelReady ? 'CHANNEL' : 'LOCATION',
              steps: [
                ...(required || assignment
                  ? [{ key: 'TARIFF', required: true, done: Boolean(assignment) }]
                  : []),
                { key: 'LOCATION', required: true, done: channelReady },
                { key: 'CHANNEL', required: true, done: false },
              ],
              facts: {},
            })
          )
        if (path.endsWith('/locations') || path.endsWith('/integrations'))
          return json({ items: [] })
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
  async function open(path = '/onboarding/plan', withLayout = false, withChannelOrigin = false) {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push(path)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const host = document.createElement('div')
    document.body.append(host)
    const BoundChannel = defineComponent({
      setup() {
        provideOnboardingState().tariffOrigin.value = 'channel'
        return () => h(RouterView)
      },
    })
    const component = withChannelOrigin ? BoundChannel : withLayout ? RouterView : PlanPage
    const wrapper = mount(component, {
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
    'мобильная шапка учитывает серверное состояние %s',
    async (state) => {
      if (state === 'assigned')
        assignment = { tariffId: 'START', termsVersion: 'terms-START', revision: 4 }
      if (state === 'legacy') required = false
      if (state === 'error')
        currentRead = async () => json({ error: { code: 'UNAVAILABLE', message: 'retry' } }, 503)
      if (state === 'pending') currentRead = () => new Promise<Response>(() => {})
      const { wrapper } = await open('/onboarding/plan?from=locations', true)
      if (state === 'error' || state === 'pending') {
        expect(wrapper.find('a[aria-label="Назад"]').exists()).toBe(false)
      } else {
        const destination = state === 'required' ? '/onboarding/company' : '/onboarding/location'
        await vi.waitFor(() =>
          expect(wrapper.get('a[aria-label="Назад"]').attributes('href')).toBe(destination),
        )
      }
      expect(posts).toHaveLength(0)
    },
  )
  async function advanceAfterAssignment(wrapper: ReturnType<typeof mount>) {
    await vi.waitFor(() =>
      expect(wrapper.get('[data-testid=tariff-state-panel]').text()).toContain('Назначен Growth'),
    )
    await button(wrapper, 'К точке и графику').trigger('click')
  }
  it('без выбранного тарифа подтверждение недоступно; цены и объёмы берёт из каталога', async () => {
    freeAccess = {
      status: 'KNOWN',
      endsAt: '2027-04-14T19:00:00Z',
      timeZone: 'Asia/Yekaterinburg',
      expired: false,
    }
    const { wrapper } = await open()
    expect(button(wrapper, 'Подтвердить тариф').attributes('disabled')).toBeDefined()
    expect(wrapper.text().replace(/\s/g, ' ')).toContain('20 000')
    expect(wrapper.findAll('s').map((item) => item.text().replace(/\s/g, ' '))).toContain(
      '1 990 ₽/мес.',
    )
    expect(wrapper.text()).toContain('2 торговые точки')
    expect(wrapper.text()).toContain(
      'Бесплатный период закончится 15 апреля 2027 в 00:00 (Asia/Yekaterinburg).',
    )
    expect(wrapper.text()).not.toContain('В закрытой бете')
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
    const { wrapper, router } = await open('/onboarding/plan', true)
    await wrapper.get('input[value="GROWTH"]').setValue()
    const confirm = button(wrapper, 'Подтвердить и продолжить')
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
  it.each(['role', 'tenant'] as const)(
    'отбрасывает поздний ответ готовности после смены контекста %s',
    async (changed) => {
      const { wrapper, router } = await open('/onboarding/plan', true)
      const ready = () =>
        json({
          complete: false,
          nextStep: 'LOCATION',
          steps: [
            { key: 'TARIFF', required: true, done: true },
            { key: 'LOCATION', required: true, done: false },
          ],
          facts: {},
        })
      let finish: ((response: Response) => void) | undefined
      readinessRead = (tenant) =>
        tenant === 't1' && !finish
          ? new Promise((resolve) => {
              finish = resolve
            })
          : Promise.resolve(ready())

      await wrapper.get('input[value="GROWTH"]').setValue()
      await button(wrapper, 'Подтвердить и продолжить').trigger('click')
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
      expect(router.currentRoute.value.name).toBe('onboarding-plan')
      const session = useSessionStore()
      if (changed === 'role') {
        session.memberships[0]!.role = 'MANAGER'
      } else {
        session.memberships.push({
          tenantId: 't2',
          organizationName: 'Другой tenant',
          role: 'OWNER',
        })
        expect(session.selectTenant('t2')).toBe(true)
      }
      finish!(ready())
      await settle()
      expect(router.currentRoute.value.name).toBe('onboarding-plan')
      expect(wrapper.text()).not.toContain('Назначен Growth')
      expect(button(wrapper, 'К точке и графику')).toBeUndefined()
      expect(posts).toHaveLength(1)
    },
  )
  it('проверяет роль ещё раз после ожидания асинхронного guard перехода', async () => {
    const { wrapper, router } = await open('/onboarding/plan', true)
    let finish: (() => void) | undefined
    const removeGuard = router.beforeEach((to) => {
      if (to.name !== 'onboarding-location') return
      return new Promise<void>((resolve) => {
        finish = resolve
      })
    })
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить и продолжить').trigger('click')
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    useSessionStore().memberships[0]!.role = 'MANAGER'
    finish!()
    await settle()
    removeGuard()

    expect(router.currentRoute.value.name).toBe('onboarding-plan')
    expect(wrapper.text()).not.toContain('Назначен Growth')
    expect(posts).toHaveLength(1)
  })
  it('после отменённого маршрута сохраняет восстановление принятого POST чтением', async () => {
    const { wrapper, router } = await open('/onboarding/plan', true)
    const removeGuard = router.beforeEach((to) => to.name !== 'onboarding-location')
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить и продолжить').trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.find('[data-testid=tariff-accepted-read-error]').exists()).toBe(true),
    )
    expect(router.currentRoute.value.name).toBe('onboarding-plan')
    expect(posts).toHaveLength(1)

    removeGuard()
    const reads = tariffReads
    await button(wrapper, 'Проверить назначение').trigger('click')
    await advanceAfterAssignment(wrapper)
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(tariffReads).toBeGreaterThan(reads)
    expect(posts).toHaveLength(1)
  })
  it('потеря ответа блокирует новую запись и сверяет подтверждённый тариф чтением', async () => {
    freeAccess = betaPeriod
    freeAccessDetails = { ...betaDetails, betaEnded: true }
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
    await vi.waitFor(() =>
      expect(wrapper.get('[data-testid=tariff-state-panel]').text()).toContain('Назначен Growth'),
    )
    expect(wrapper.text()).toContain(betaFreeUntil)
    await button(wrapper, 'К точке и графику').trigger('click')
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
    await advanceAfterAssignment(wrapper)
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
    respond = async () => {
      assignment = { tariffId: 'GROWTH', termsVersion: 'terms-new', revision: 1 }
      return json(assignment)
    }
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await advanceAfterAssignment(wrapper)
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
    await advanceAfterAssignment(wrapper)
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
      'Growth на прежних условиях',
    )
    expect(button(wrapper, 'К точке и графику').exists()).toBe(true)
    expect(button(wrapper, 'Повторить подтверждение')).toBeUndefined()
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
    expect(wrapper.text()).toContain('Проверка завершена. Назначение отсутствует.')
    expect(button(wrapper, 'Повторить подтверждение')).toBeUndefined()
    expect(wrapper.find('[data-testid=tariff-refusal]').exists()).toBe(false)
    expect(posts).toHaveLength(1)
  })
  it('сохраняет видимую справку при отправке и открывает её при неизвестном результате без POST', async () => {
    let finish!: (response: Response) => void
    respond = () =>
      new Promise((resolve) => {
        finish = resolve
      })
    const { wrapper } = await open()
    const help = button(wrapper, 'Подробнее о тарифах')
    help.element.focus()
    await help.trigger('click')
    await vi.waitFor(() =>
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
        'Условия тарифов',
      ),
    )
    const close = [...document.body.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === 'Закрыть',
    )!
    close.click()
    await vi.waitFor(() => expect(document.activeElement).toBe(help.element))
    expect(posts).toHaveLength(0)

    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(help.attributes('disabled')).toBeDefined()
    expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined()
    expect(wrapper.get('input[value="GROWTH"]').element).toHaveProperty('checked', true)
    expect(wrapper.find('form .onboarding-actions').exists()).toBe(true)

    finish(json({ error: { code: 'UNAVAILABLE', message: 'retry' } }, 503))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Результат пока неизвестен'))
    expect(help.attributes('disabled')).toBeUndefined()
    await help.trigger('click')
    await vi.waitFor(() =>
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
        'Вы выбрали Growth',
      ),
    )
    expect(posts).toHaveLength(1)
  })
  it('после сверки оставляет Start отдельно от кандидата Growth и предлагает только явный повтор', async () => {
    assignment = { tariffId: 'START', termsVersion: '2026-11-18.r8', revision: 4 }
    catalogPlans = catalogPlans.map((item) => ({ ...item, termsVersion: '2026-11-18.r8' }))
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper, router } = await open('/onboarding/plan?from=locations')
    expect(wrapper.get('input[value="START"]').element).toHaveProperty('checked', true)
    await wrapper.get('input[value="GROWTH"]').setValue()
    expect(wrapper.text()).toContain('Сейчас действует Start')
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await settle()
    await button(wrapper, 'Проверить назначение').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Start на прежних условиях'))
    expect(wrapper.text()).toContain('Предложение Growth от 18.11.2026')
    expect(wrapper.get('input[value="GROWTH"]').element).toHaveProperty('checked', true)
    expect(button(wrapper, 'Повторить подтверждение').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'Отмена').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-location'))
    expect(posts).toHaveLength(1)
  })
  it('подставленный from=channel не открывает контекст VK', async () => {
    assignment = { tariffId: 'PRO', termsVersion: 'terms-PRO', revision: 4 }
    const { wrapper, router } = await open('/onboarding/plan?from=channel')
    expect(wrapper.text()).toContain('Выберите тариф')
    expect(wrapper.get('input[value="PRO"]').element).toHaveProperty('checked', true)
    await button(wrapper, 'Назад').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-company'))
    expect(posts).toHaveLength(0)
  })
  it.each(['START', 'GROWTH', 'PRO'] as const)(
    'отмена связанного сравнения VK возвращает к источнику с действующим %s',
    async (tariffId) => {
      channelReady = true
      assignment = { tariffId, termsVersion: `terms-${tariffId}`, revision: 4 }
      const { wrapper, router } = await open('/onboarding/plan?from=channel', true, true)
      await vi.waitFor(() => expect(wrapper.text()).toContain('Сравнить тарифы'))
      expect(wrapper.get(`input[value="${tariffId}"]`).element).toHaveProperty('checked', true)
      await wrapper.get(`input[value="${tariffId === 'START' ? 'GROWTH' : 'START'}"]`).setValue()
      await button(wrapper, 'Отмена').trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-channel'))
      expect(posts).toHaveLength(0)
      expect(assignment).toMatchObject({ tariffId, revision: 4 })
    },
  )
  it('отзыв права во время POST отбрасывает позднее назначение интерфейса', async () => {
    let finish!: (response: Response) => void
    respond = () =>
      new Promise((resolve) => {
        finish = resolve
      })
    const { wrapper, router } = await open()
    await wrapper.get('input[value="GROWTH"]').setValue()
    await button(wrapper, 'Подтвердить Growth').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    useSessionStore().memberships[0]!.role = 'MANAGER'
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
    finish(json(assignment))
    await settle()
    expect(wrapper.text()).toContain('Выбор тарифа доступен владельцу')
    expect(wrapper.text()).not.toContain('Назначен Growth')
    expect(router.currentRoute.value.name).toBe('onboarding-plan')
    expect(posts).toHaveLength(1)
  })
  it.each([true, false])(
    'показывает подтверждённую бету до назначения (required=%s)',
    async (selectionRequired) => {
      required = selectionRequired
      freeAccess = betaPeriod
      freeAccessDetails = betaDetails
      const { wrapper } = await open()
      const betaUntil = 'Компания участвует в закрытой бете по 31 марта 2027 включительно.'
      expect(wrapper.text()).toContain(betaUntil)
      expect(wrapper.text()).toContain(betaFreeUntil)
      expect(wrapper.text()).toContain('0 ₽')
      expect(wrapper.findAll('.tariff-beta-badge')).toHaveLength(4)
      expect(wrapper.findAll('s').map((item) => item.text().replace(/\s/g, ' '))).toContain(
        '1 990 ₽/мес.',
      )
      expect(button(wrapper, 'Подтвердить тариф').attributes('disabled')).toBeDefined()

      await button(wrapper, 'Подробнее о тарифах').trigger('click')
      await vi.waitFor(() => {
        const dialog = document.body.querySelector('[role="dialog"]')
        expect(dialog?.textContent).toContain(betaUntil)
        expect(dialog?.textContent).toContain(betaFreeUntil)
      })
      expect(posts).toHaveLength(0)
    },
  )
  it('показывает бесплатный доступ после завершения беты до истечения срока', async () => {
    freeAccess = betaPeriod
    freeAccessDetails = { ...betaDetails, betaEnded: true }
    const { wrapper } = await open()
    expect(wrapper.text()).toContain(
      'Компания участвовала в закрытой бете по 31 марта 2027 включительно.',
    )
    expect(wrapper.text()).toContain(betaFreeUntil)
    expect(wrapper.text()).toContain('0 ₽')
    expect(wrapper.text()).not.toContain('В закрытой бете')
    expect(wrapper.text()).not.toContain('Компания участвует')
    expect(wrapper.find('.tariff-beta-badge').exists()).toBe(false)
    expect(posts).toHaveLength(0)
  })
  it('показывает истечение подтверждённой беты по серверному признаку', async () => {
    freeAccess = { ...betaPeriod, expired: true }
    freeAccessDetails = { ...betaDetails, betaEnded: true }
    const { wrapper } = await open()
    expect(wrapper.text()).toContain(
      'Бесплатный период закончился 15 апреля 2027 в 00:00 (Asia/Yekaterinburg).',
    )
    expect(wrapper.text()).not.toContain(betaFreeUntil)
    expect(wrapper.findAll('s')).toHaveLength(0)
    expect(wrapper.findAll('span').map((item) => item.text())).not.toContain('0 ₽')
    expect(wrapper.find('.tariff-beta-badge').exists()).toBe(false)
    expect(posts).toHaveLength(0)
  })
  it('показывает штатное ожидание пяти недель без даты и повторного чтения', async () => {
    freeAccess = { status: 'UNKNOWN' }
    freeAccessDetails = { kind: 'FIRST_TARIFF_TRIAL', state: 'PENDING_FIRST_SELECTION' }
    const { wrapper } = await open()
    const trialCopy = 'Пять недель с первого успешно сохранённого выбора тарифа.'
    expect(wrapper.text()).toContain(trialCopy)
    expect(wrapper.text()).not.toContain('Дата окончания')
    expect(wrapper.text()).not.toContain('Повторить чтение срока')
    expect(wrapper.findAll('s')).toHaveLength(0)
    expect(wrapper.find('.tariff-beta-badge').exists()).toBe(false)
    await button(wrapper, 'Подробнее о тарифах').trigger('click')
    await vi.waitFor(() =>
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(trialCopy),
    )
    expect(posts).toHaveLength(0)
  })
  it('показывает подтверждённую границу начатых пяти недель без beta-подписей', async () => {
    freeAccess = { ...betaPeriod, endsAt: '2027-05-10T19:00:00Z' }
    freeAccessDetails = { kind: 'FIRST_TARIFF_TRIAL', state: 'STARTED' }
    assignment = { tariffId: 'GROWTH', termsVersion: 'terms-GROWTH', revision: 1 }
    const { wrapper } = await open()
    expect(wrapper.text()).toContain(
      'Бесплатный период закончится 11 мая 2027 в 00:00 (Asia/Yekaterinburg).',
    )
    expect(wrapper.text()).not.toContain('В закрытой бете')
    expect(wrapper.text()).not.toContain('Пять недель с первого')
    expect(wrapper.find('.tariff-beta-badge').exists()).toBe(false)
    expect(posts).toHaveLength(0)
  })
  it.each([
    [undefined, 'Дата окончания бесплатного периода пока недоступна.'],
    [{ status: 'UNKNOWN' }, 'Дата окончания бесплатного периода пока недоступна.'],
    [{ status: 'NONE' }, 'Для организации нет бесплатного периода.'],
    [{ status: 'UNAVAILABLE' }, 'Не удалось прочитать срок бесплатного доступа.'],
    [
      {
        status: 'KNOWN',
        endsAt: '2027-04-14T19:00:00Z',
        timeZone: 'Asia/Yekaterinburg',
        expired: true,
      },
      'Бесплатный период закончился 15 апреля 2027 в 00:00 (Asia/Yekaterinburg).',
    ],
  ] as const)('показывает отдельное состояние срока %j', async (value, copy) => {
    freeAccess = value
    const { wrapper } = await open()
    expect(wrapper.text()).toContain(copy)
    expect(wrapper.find('s').exists()).toBe(false)
    expect(wrapper.find('.tariff-beta-badge').exists()).toBe(false)
    if (freeAccess?.status === 'UNAVAILABLE') {
      const readsBefore = tariffReads
      freeAccess = { status: 'NONE' }
      await button(wrapper, 'Повторить чтение срока').trigger('click')
      await vi.waitFor(() =>
        expect(wrapper.text()).toContain('Для организации нет бесплатного периода.'),
      )
      expect(tariffReads).toBe(readsBefore + 1)
    }
    expect(posts).toHaveLength(0)
  })
})
