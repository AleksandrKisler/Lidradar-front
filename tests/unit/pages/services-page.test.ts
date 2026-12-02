import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, defineComponent, h } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { fetchMe, useSessionStore } from '@/entities/session'
import { tariffLabel } from '@/entities/organization'
import { ServicesPage, provideOnboardingTariffAction } from '@/pages/onboarding'
import type { Schema } from '@/shared/api'
import {
  provideOnboardingNavigation,
  type OnboardingNavigationRequest,
} from '@/pages/onboarding/model/navigation'
import { provideOnboardingState } from '@/pages/onboarding/model/state'

vi.mock('@/entities/session/api/auth-api', () => ({
  fetchMe: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
}))

const user = {
  id: 'user-1',
  email: 'a@b.c',
  displayName: 'Мария Владелец',
  status: 'ACTIVE' as const,
  createdAt: '2026-10-13T00:00:00Z',
  updatedAt: '2026-10-13T00:00:00Z',
  emailVerifiedAt: null,
  deletionDueAt: null,
}
const service = {
  id: 's-1',
  locationId: null,
  name: 'Полировка кузова',
  normalizedName: 'полировка кузова',
  priceFrom: '31000.00',
  priceTo: '31000.00',
  currency: 'RUB',
  active: true,
  createdAt: '2026-09-01T09:00:00Z',
  updatedAt: '2026-09-01T09:00:00Z',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30))
  await flushPromises()
}

const proAssignment = { tariffId: 'PRO', termsVersion: '2026-11-28' } as const
const proPlan = {
  ...proAssignment,
  id: 'PRO',
  monthlyPriceMinor: 349000,
  sourceLimit: 8,
  messageThreshold: 40000,
  locationLimit: 3,
  seatLimit: 10,
  currency: 'RUB',
}

const readiness = (done: boolean) => json({ steps: [{ key: 'SERVICES', required: true, done }] })

describe('страница «Услуги» (шаг 4)', () => {
  let servicesResponse: (tenant: string | null) => Promise<Response>
  let locationsResponse: () => Promise<Response>
  let createResponse: () => Promise<Response>
  let statusResponse: (tenant: string | null) => Promise<Response>
  let statusReads: (string | null)[]
  let assignedTariff: Pick<Schema<'TariffAssignment'>, 'tariffId' | 'termsVersion'> | null
  let catalogReads: (string | null)[]
  let posts: unknown[]

  beforeEach(async () => {
    setActivePinia(createPinia())
    localStorage.clear()
    posts = []
    statusReads = []
    catalogReads = []
    assignedTariff = null
    statusResponse = async () => readiness(true)
    vi.mocked(fetchMe).mockResolvedValue({
      user,
      memberships: [{ tenantId: 't-1', organizationName: 'Студия', role: 'OWNER' }],
      canCreateOrganization: false,
    })
    await useSessionStore().bootstrap()
    servicesResponse = async () => json({ items: [service] })
    locationsResponse = async () => json({ items: [] })
    createResponse = async () => json({ ...service, id: 's-2', name: 'Керамика' }, 201)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname
        if (path === '/api/v1/services' && request.method === 'POST') {
          posts.push(await request.clone().json())
          return createResponse()
        }
        const tenant = request.headers.get('X-Tenant-ID')
        if (path === '/api/v1/services') return servicesResponse(tenant)
        if (path === '/api/v1/organization/onboarding') {
          statusReads.push(tenant)
          return statusResponse(tenant)
        }
        if (path === '/api/v1/organization/tariff')
          return json({ required: false, assignment: assignedTariff })
        if (path === '/api/v1/organization/tariffs') {
          catalogReads.push(tenant)
          return json({ items: [proPlan] })
        }
        if (path === '/api/v1/locations') return locationsResponse()
        if (path === '/api/v1/organization')
          return json({
            id: 't-1',
            name: 'Студия',
            defaultTimezone: 'Europe/Moscow',
            defaultCurrency: 'RUB',
            status: 'ACTIVE',
            createdAt: '2026-09-01T00:00:00Z',
            updatedAt: '2026-09-01T00:00:00Z',
          })
        return json({ error: { code: 'NOT_FOUND', message: 'x', traceId: 't' } }, 404)
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  async function mountPage() {
    const otherStep = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/onboarding/services',
          name: 'onboarding-services',
          meta: { onboardingStep: 'SERVICES' },
          component: ServicesPage,
        },
        {
          path: '/onboarding/channel',
          name: 'onboarding-channel',
          meta: { onboardingStep: 'CHANNEL' },
          component: otherStep,
        },
        {
          path: '/onboarding/location',
          name: 'onboarding-location',
          meta: { onboardingStep: 'LOCATION' },
          component: otherStep,
        },
      ],
    })
    await router.push('/onboarding/services')
    await router.isReady()
    const wizard = defineComponent({
      setup() {
        const session = useSessionStore()
        provideOnboardingState()
        const tariffAction = provideOnboardingTariffAction()
        const { facts, pending } = provideOnboardingNavigation(
          computed<OnboardingNavigationRequest | null>(() => {
            const { tenantId, role, user } = session
            if (
              router.currentRoute.value.name !== 'onboarding-services' ||
              !tenantId ||
              !role ||
              !user
            )
              return null
            return { viewer: { tenantId, role, userId: user.id }, route: 'onboarding-services' }
          }),
          async () => {},
        )
        return () => {
          const action = tariffAction.value
          const tariff = facts.value?.tariff.assignment?.tariffId
          return [
            tariff && action
              ? h(
                  'button',
                  {
                    type: 'button',
                    'aria-label': `Условия тарифа ${tariffLabel(tariff)}`,
                    disabled: pending.value || !action.enabled(),
                    onClick: (event: MouseEvent) => action.open(event.currentTarget as HTMLElement),
                  },
                  tariffLabel(tariff),
                )
              : null,
            h(RouterView),
          ]
        }
      },
    })
    const wrapper = mount(wizard, {
      attachTo: document.body,
      global: {
        plugins: [
          router,
          [
            VueQueryPlugin,
            { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          ],
        ],
      },
    })
    await settle()
    const continueButton = () =>
      wrapper.get<HTMLButtonElement>('.onboarding-actions button:last-child')
    return { wrapper, router, continueButton }
  }

  it('показывает каталог с точкой и ценой, форму, подсказку про диапазон и подвал шага', async () => {
    const { wrapper } = await mountPage()
    expect(wrapper.get('h1').text()).toBe('Добавьте основные услуги')
    const row = wrapper.get('ul[aria-label="Добавленные услуги"] li')
    expect(row.text()).toContain('Полировка кузова')
    expect(row.text()).toContain('Все точки')
    expect(row.text().replace(/\s/g, ' ')).toContain('31 000 ₽')
    expect(wrapper.text()).toContain('Услуга')
    expect(wrapper.text()).toContain('Точка')
    expect(wrapper.text()).toContain('Цена')
    expect(wrapper.text()).toContain(
      'Для точной цены введите одну сумму в обоих полях. Если цена пока неизвестна, оставьте поля пустыми.',
    )
    expect(wrapper.text()).toContain('Далее: Источник сообщений')
    expect(wrapper.get('input[name="priceFrom"]').attributes('placeholder')).toBeUndefined()
    expect(wrapper.get('input[name="serviceName"]').attributes('placeholder')).toBe(
      'Введите название',
    )
    expect(wrapper.get('form').find('.onboarding-actions').exists()).toBe(true)
    wrapper.unmount()
  })

  it('мастер принимает 200 Unicode-символов имени и отклоняет 201 без второго POST', async () => {
    const { wrapper } = await mountPage()
    const input = () => wrapper.get('input[name="serviceName"]')
    const accepted = '🧽'.repeat(200)
    // Native maxlength counts UTF-16 units; the API and schema count code points.
    expect(input().attributes('maxlength')).toBeUndefined()
    await input().setValue(accepted)
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ name: accepted })
    await input().setValue(accepted + '🧽')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(posts).toHaveLength(1)
    expect(input().attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('Не более 200 символов')
    wrapper.unmount()
  })

  it('цена «до» меньше цены «от»: запрос не уходит, оба поля красные, ошибка заменяет подсказку', async () => {
    const { wrapper } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Керамика')
    await wrapper.get('input[name="priceFrom"]').setValue('90000')
    await wrapper.get('input[name="priceTo"]').setValue('50000')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(posts).toHaveLength(0)
    const note = wrapper.get('#service-price-note')
    expect(note.text()).toBe('Цена «до» не может быть меньше цены «от».')
    // Постоянная живая область: текст меняется с подсказки на ошибку, и читалка её озвучивает.
    expect(note.attributes('aria-live')).toBe('polite')
    expect(wrapper.text()).not.toContain(
      'Для точной цены введите одну сумму в обоих полях. Если цена пока неизвестна, оставьте поля пустыми.',
    )
    const summary = wrapper.get('button[type="button"].text-link')
    expect(summary.text()).toBe('К полю')
    expect(summary.element.parentElement?.textContent).toContain(note.text())
    wrapper.get<HTMLInputElement>('input[name="serviceName"]').element.focus()
    await summary.trigger('click')
    expect(document.activeElement).toBe(wrapper.get('input[name="priceTo"]').element)
    for (const name of ['priceFrom', 'priceTo']) {
      expect(wrapper.get(`input[name="${name}"]`).attributes('aria-invalid')).toBe('true')
      expect(wrapper.get(`input[name="${name}"]`).attributes('aria-describedby')).toBe(
        'service-price-note',
      )
    }
    wrapper.unmount()
  })

  it('пустые цены уходят как null; «Добавляем…» сохраняет имя кнопки; форма очищается после успеха', async () => {
    assignedTariff = proAssignment
    let finish: (response: Response) => void = () => {}
    createResponse = () => new Promise((resolve) => (finish = resolve))
    const { wrapper, router, continueButton } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Керамика')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(continueButton().element.disabled).toBe(true)
    await router.push('/onboarding/channel')
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    const tariffButton = wrapper.get<HTMLButtonElement>('button[aria-label="Условия тарифа Pro"]')
    expect(tariffButton.element.disabled).toBe(true)
    await tariffButton.trigger('click')
    expect(catalogReads).toEqual([])
    const busy = wrapper.get('button[aria-busy="true"]')
    expect(busy.get('span[aria-hidden="true"]').text()).toBe('Добавляем…')
    expect(busy.get('.sr-only').text()).toBe('Добавить услугу')
    expect(wrapper.get('input[name="serviceName"]').attributes('disabled')).toBeDefined()
    expect(posts).toEqual([
      { name: 'Керамика', locationId: null, priceFrom: null, priceTo: null, currency: 'RUB' },
    ])
    finish(json({ ...service, id: 's-2', name: 'Керамика' }, 201))
    await settle()
    expect((wrapper.get('input[name="serviceName"]').element as HTMLInputElement).value).toBe('')
    wrapper.unmount()
  })

  it('двойная отправка даёт один запрос', async () => {
    createResponse = () => new Promise(() => {})
    const { wrapper } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Керамика')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(posts).toHaveLength(1)
    wrapper.unmount()
  })

  it('первичная загрузка: каркасы карточек, без полей; «Назад» доступна, «Продолжить» — не кнопка', async () => {
    servicesResponse = () => new Promise(() => {})
    const { wrapper } = await mountPage()
    expect(wrapper.get('[role="status"]').attributes('aria-label')).toBe('Загрузка услуг')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.findAll('button').map((b) => b.text())).toEqual(['Назад'])
    expect(wrapper.text()).toContain('Продолжить')
    wrapper.unmount()
  })

  it('три услуги подряд: каждая появляется в «Добавленные услуги», фокус возвращается к названию', async () => {
    const items = [service]
    servicesResponse = async () => json({ items })
    createResponse = async () => {
      const created = { ...service, id: `s-${items.length + 1}`, name: `Услуга ${items.length}` }
      items.push(created)
      return json(created, 201)
    }
    const { wrapper } = await mountPage()
    for (const title of ['Первая', 'Вторая', 'Третья']) {
      await wrapper.get('input[name="serviceName"]').setValue(title)
      await wrapper.get('form').trigger('submit')
      await settle()
      expect(document.activeElement).toBe(wrapper.get('input[name="serviceName"]').element)
    }
    expect(posts).toHaveLength(3)
    expect(wrapper.findAll('ul[aria-label="Добавленные услуги"] li')).toHaveLength(4)
    wrapper.unmount()
  })

  it('очистка полей V2 сохраняет другие значения, фокус и маршрут, не отправляет запрос', async () => {
    const { wrapper, router } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Черновик')
    await wrapper.get('input[name="priceFrom"]').setValue('100')
    await wrapper.get('input[name="priceTo"]').setValue('200')
    await wrapper.get('button[aria-label="Очистить цену от"]').trigger('click')
    await settle()
    expect((wrapper.get('input[name="priceFrom"]').element as HTMLInputElement).value).toBe('')
    expect((wrapper.get('input[name="serviceName"]').element as HTMLInputElement).value).toBe(
      'Черновик',
    )
    expect((wrapper.get('input[name="priceTo"]').element as HTMLInputElement).value).toBe('200')
    expect(document.activeElement).toBe(wrapper.get('input[name="priceFrom"]').element)
    await wrapper.get('button[aria-label="Очистить название услуги"]').trigger('click')
    await settle()
    expect((wrapper.get('input[name="serviceName"]').element as HTMLInputElement).value).toBe('')
    expect((wrapper.get('input[name="priceTo"]').element as HTMLInputElement).value).toBe('200')
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    expect(document.activeElement).toBe(wrapper.get('input[name="serviceName"]').element)
    expect(posts).toHaveLength(0)
    wrapper.unmount()
  })

  it('ошибка сервера: введённое сохраняется, фокус на названии, плашка с идентификатором', async () => {
    createResponse = async () =>
      json({ error: { code: 'INTERNAL', message: 'boom', traceId: 't-77' } }, 500)
    const { wrapper } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Керамика')
    await wrapper.get('input[name="priceFrom"]').setValue('5000')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(wrapper.text()).toContain('t-77')
    expect((wrapper.get('input[name="serviceName"]').element as HTMLInputElement).value).toBe(
      'Керамика',
    )
    expect(document.activeElement).toBe(wrapper.get('input[name="serviceName"]').element)
    wrapper.unmount()
  })

  it('пока не пришли точки, показывается каркас: услугу нельзя привязать к неизвестной точке', async () => {
    locationsResponse = () => new Promise(() => {})
    const { wrapper } = await mountPage()
    expect(wrapper.find('input[name="serviceName"]').exists()).toBe(false)
    expect(wrapper.get('[role="status"]').attributes('aria-label')).toBe('Загрузка услуг')
    wrapper.unmount()
  })

  it('«Назад» ведёт к шагу 03, «Продолжить» — к шагу 05', async () => {
    const { wrapper, router } = await mountPage()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Продолжить')!
      .trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('onboarding-channel')
    await router.push('/onboarding/services')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Назад')!
      .trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('onboarding-location')
    wrapper.unmount()
  })

  it('пустой каталог: «Услуг пока нет.»; сбой загрузки: плашка с повтором', async () => {
    servicesResponse = async () => json({ items: [] })
    const first = await mountPage()
    expect(first.wrapper.text()).toContain('Услуг пока нет.')
    first.wrapper.unmount()
    servicesResponse = async () =>
      json({ error: { code: 'INTERNAL', message: 'x', traceId: 't-5' } }, 500)
    const second = await mountPage()
    expect(second.wrapper.text()).toContain('Не удалось загрузить услуги')
    expect(second.continueButton().element.disabled).toBe(true)
    second.wrapper.unmount()
  })

  it.each([
    ['пустой каталог', []],
    ['только отключённая услуга', [{ ...service, active: false }]],
  ])('%s: невалидное имя не создаёт услугу и не открывает 05', async (_title, items) => {
    servicesResponse = async () => json({ items })
    statusResponse = async () => readiness(false)
    const { wrapper, router, continueButton } = await mountPage()
    expect(wrapper.text()).toContain('Услуг пока нет. Загрузите прайс или добавьте услугу вручную.')
    expect(continueButton().element.disabled).toBe(true)
    const add = wrapper.get<HTMLButtonElement>('button[type="submit"]')
    expect(add.element.disabled).toBe(false)
    expect(add.attributes('aria-disabled')).toBeUndefined()
    add.element.click()
    await settle()
    expect(add.element.disabled).toBe(true)
    expect(wrapper.text()).toContain('Введите название услуги')
    expect(document.activeElement).toBe(wrapper.get('input[name="serviceName"]').element)
    await continueButton().trigger('click')
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    expect(posts).toHaveLength(0)
    wrapper.unmount()
  })

  it('каталог выводит четыре формата цены и открывает следующую страницу по кнопке', async () => {
    servicesResponse = async () =>
      json({
        items: [
          service,
          { ...service, id: 's-2', priceFrom: '8000', priceTo: '12000' },
          { ...service, id: 's-3', priceFrom: null, priceTo: null },
          { ...service, id: 's-4', priceFrom: '1500', priceTo: null },
          { ...service, id: 's-5', name: 'Озонация' },
        ],
      })
    const { wrapper } = await mountPage()
    const prices = () =>
      wrapper
        .findAll('#onboarding-catalog-services li > span:last-child')
        .map((item) => item.text().replace(/\s/g, ' '))
    expect(prices()).toEqual(['31 000 ₽', '8 000–12 000 ₽', 'Не указана', 'от 1 500 ₽'])
    expect(
      wrapper.get('button[aria-label="Предыдущие услуги"]').attributes('disabled'),
    ).toBeDefined()
    await wrapper.get('button[aria-label="Следующие услуги"]').trigger('click')
    expect(wrapper.get('#onboarding-catalog-services').text()).toContain('Озонация')
    await wrapper.get('button[aria-label="Предыдущие услуги"]').trigger('click')
    expect(prices()).toHaveLength(4)
    wrapper.unmount()
  })

  it('после единственного POST обновляет каталог, ждёт SERVICES.done и остаётся на 04', async () => {
    const items: (typeof service)[] = []
    let resolveStatus: (value: Response) => void = () => {}
    servicesResponse = async () => json({ items })
    statusResponse = async () => readiness(false)
    createResponse = async () => {
      items.push(service)
      statusResponse = () =>
        new Promise((resolve) => {
          resolveStatus = resolve
        })
      return json(service, 201)
    }
    const { wrapper, router, continueButton } = await mountPage()
    expect(continueButton().element.disabled).toBe(true)
    await wrapper.get('input[name="serviceName"]').setValue(service.name)
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(posts).toHaveLength(1)
    expect(wrapper.get('#onboarding-catalog-services').text()).toContain(service.name)
    expect(statusReads).toEqual(['t-1', 't-1'])
    expect(continueButton().element.disabled).toBe(true)
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    statusResponse = async () => readiness(true)
    resolveStatus(readiness(true))
    await settle()
    expect(continueButton().element.disabled).toBe(false)
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    await continueButton().trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('onboarding-channel')
    expect(statusReads).toEqual(['t-1', 't-1', 't-1'])
    expect(posts).toHaveLength(1)
    wrapper.unmount()
  })

  it('при сохранённой активной услуге переход с неверной ценой не делает POST, возврат сохраняет черновик', async () => {
    const { wrapper, router, continueButton } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Черновик')
    await wrapper.get('input[name="priceFrom"]').setValue('-10')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(wrapper.get('input[name="priceFrom"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('input[name="priceTo"]').attributes('aria-invalid')).toBeUndefined()
    expect(continueButton().element.disabled).toBe(false)
    await continueButton().trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('onboarding-channel')
    expect(posts).toHaveLength(0)
    await router.push('/onboarding/services')
    await settle()
    expect(wrapper.get<HTMLInputElement>('input[name="serviceName"]').element.value).toBe(
      'Черновик',
    )
    expect(wrapper.get<HTMLInputElement>('input[name="priceFrom"]').element.value).toBe('-10')
    wrapper.unmount()
  })

  it('ошибка контрольного GET оставляет пользователя на 04 и блокирует переход', async () => {
    const { wrapper, router, continueButton } = await mountPage()
    expect(continueButton().element.disabled).toBe(false)
    statusResponse = async () => json({ error: { code: 'INTERNAL' } }, 500)
    await continueButton().trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    expect(continueButton().element.disabled).toBe(true)
    expect(posts).toHaveLength(0)
    wrapper.unmount()
  })

  it('ответ владельцу после потери роли не открывает 05', async () => {
    let resolveStatus: (value: Response) => void = () => {}
    const { wrapper, router, continueButton } = await mountPage()
    statusResponse = () =>
      new Promise((resolve) => {
        resolveStatus = resolve
      })
    await continueButton().trigger('click')
    await settle()
    const ownerResponse = resolveStatus
    useSessionStore().memberships = [
      { tenantId: 't-1', role: 'MANAGER', organizationName: 'Студия' },
    ]
    await settle()
    ownerResponse(readiness(true))
    await settle()
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    expect(posts).toHaveLength(0)
    wrapper.unmount()
  })

  it('ответ записи в прежнюю компанию не очищает черновик новой компании и не сверяет статус повторно', async () => {
    let resolveCreate: (value: Response) => void = () => {}
    createResponse = () =>
      new Promise((resolve) => {
        resolveCreate = resolve
      })
    servicesResponse = async (tenant) => json({ items: tenant === 't-1' ? [service] : [] })
    statusResponse = async (tenant) => readiness(tenant === 't-1')
    const { wrapper, router, continueButton } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Услуга первой компании')
    await wrapper.get('form').trigger('submit')
    await settle()
    const session = useSessionStore()
    session.memberships = [
      ...session.memberships,
      { tenantId: 't-2', role: 'OWNER', organizationName: 'Другая студия' },
    ]
    session.selectTenant('t-2')
    await settle()
    await wrapper.get('input[name="serviceName"]').setValue('Черновик второй компании')
    resolveCreate(json(service, 201))
    await settle()
    expect(wrapper.get<HTMLInputElement>('input[name="serviceName"]').element.value).toBe(
      'Черновик второй компании',
    )
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    expect(statusReads).toEqual(['t-1', 't-2'])
    expect(continueButton().element.disabled).toBe(true)
    expect(posts).toHaveLength(1)
    wrapper.unmount()
  })

  it('конфликт незавершённого тарифа запускает сверку статуса без повторного POST', async () => {
    createResponse = async () => json({ error: { code: 'TARIFF_SELECTION_REQUIRED' } }, 409)
    const { wrapper } = await mountPage()
    await wrapper.get('input[name="serviceName"]').setValue('Черновик')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(statusReads).toEqual(['t-1', 't-1'])
    expect(posts).toHaveLength(1)
    expect(wrapper.get<HTMLInputElement>('input[name="serviceName"]').element.value).toBe(
      'Черновик',
    )
    wrapper.unmount()
  })

  it('условия действующего тарифа открываются лениво, сохраняют маршрут и поля и возвращают фокус', async () => {
    assignedTariff = proAssignment
    const { wrapper, router } = await mountPage()
    const input = wrapper.get<HTMLInputElement>('input[name="serviceName"]')
    await input.setValue('Черновик')
    const trigger = wrapper.get<HTMLButtonElement>('button[aria-label="Условия тарифа Pro"]')
    expect(trigger.text()).toBe('Pro')
    expect(catalogReads).toEqual([])
    trigger.element.focus()
    await trigger.trigger('click')
    await settle()
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    expect(dialog?.textContent).toContain('Условия тарифов')
    expect(dialog?.textContent).toContain('Условия от 28.11.2026')
    expect(dialog?.textContent).toContain('Pro ·')
    expect(dialog?.textContent).not.toContain('Назад к выбору тарифов')
    expect(catalogReads).toEqual(['t-1'])
    const close = dialog?.querySelector<HTMLButtonElement>('button[aria-label="Закрыть окно"]')
    expect(close).toBeDefined()
    close?.click()
    await settle()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)
    expect(input.element.value).toBe('Черновик')
    expect(router.currentRoute.value.name).toBe('onboarding-services')
    expect(
      vi
        .mocked(fetch)
        .mock.calls.every(([request]) => request instanceof Request && request.method === 'GET'),
    ).toBe(true)
    wrapper.unmount()
  })
})
