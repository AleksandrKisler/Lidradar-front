import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { fetchMe, useSessionStore } from '@/entities/session'
import { RiskFeed } from '@/widgets/risk-feed'
import { RadarPage } from '@/pages/radar'
import { riskDetailFixture } from '../fixtures/risk-detail'

vi.mock('@/entities/session/api/auth-api', () => ({
  fetchMe: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
}))

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function mountFeed(
  items: unknown[],
  props: Record<string, unknown> = {},
  fetchItems: (request: Request) => Promise<Response> = async () =>
    jsonResponse({ items, nextCursor: null }),
) {
  vi.stubGlobal('fetch', vi.fn(fetchItems))
  const wrapper = mount(RiskFeed, {
    props: { tenantId: 'tenant-a', filters: {}, timeZone: 'UTC', ...props },
    global: {
      plugins: [
        [
          VueQueryPlugin,
          { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        ],
      ],
      // Цель ссылки попадает в атрибут: так видно, куда ведёт действие.
      stubs: {
        RouterLink: {
          props: ['to'],
          template: '<a :data-to="JSON.stringify(to)"><slot /></a>',
        },
      },
    },
  })
  await vi.waitFor(() => expect(wrapper.find('[role="status"][aria-label]').exists()).toBe(false), {
    timeout: 2000,
  })
  await flushPromises()
  return wrapper
}

describe('лента Radar: пустое состояние', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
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
  afterEach(() => vi.unstubAllGlobals())

  it('источник подключён или неизвестен: спокойное «всё под контролем»', async () => {
    const wrapper = await mountFeed([])
    expect(wrapper.text()).toContain('Сейчас всё под контролем')
    expect(wrapper.text()).not.toContain('Источник сообщений не подключён')
    wrapper.unmount()
  })

  it('ошибка догрузки сохраняет карточки и повторяет тот же cursor', async () => {
    const cursors: (string | null)[] = []
    const nextRisk = { ...riskDetailFixture, risk: { ...riskDetailFixture.risk, id: 'risk-2' } }
    const wrapper = await mountFeed([], {}, async (request) => {
      const cursor = new URL(request.url).searchParams.get('cursor')
      cursors.push(cursor)
      if (!cursor) return jsonResponse({ items: [riskDetailFixture], nextCursor: 'page-2' })
      if (cursors.length === 2) throw new TypeError('offline')
      return jsonResponse({ items: [nextRisk], nextCursor: null })
    })
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Показать ещё')!
      .trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Не удалось загрузить ещё риски'))
    expect(wrapper.text()).not.toContain('Не удалось обновить данные')
    expect(
      wrapper.findAll('[data-risk-id]').map((card) => card.attributes('data-risk-id')),
    ).toEqual(['risk-1'])

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Повторить загрузку')!
      .trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[data-risk-id]')).toHaveLength(2))
    expect(cursors).toEqual([null, 'page-2', 'page-2'])
    expect(wrapper.text()).toContain('Это все активные риски по выбранным фильтрам.')
    wrapper.unmount()
  })

  it('источник не подключён: честное сообщение и путь к подключению вместо успокоения', async () => {
    const wrapper = await mountFeed([], { sourceMissing: true, canConnectSource: true })
    expect(wrapper.get('h2:not(#risk-feed-title)').text()).toBe('Источник сообщений не подключён')
    expect(wrapper.text()).toContain(
      'Подключите Telegram: первые риски появятся вместе с сообщениями',
    )
    expect(wrapper.text()).not.toContain('под контролем')
    const link = wrapper.get('a')
    expect(link.text()).toBe('Подключить источник')
    expect(JSON.parse(link.attributes('data-to')!)).toEqual({ name: 'integrations' })
    wrapper.unmount()
  })

  it('следующий шаг «Источник» — действие в пустой ленте ведёт через серверное продолжение', async () => {
    const wrapper = await mountFeed([], {
      sourceMissing: true,
      canConnectSource: true,
      resumeSourceSetup: true,
      sourceQuota: 'На тарифе Start занято 0 из 2 слотов.',
    })
    expect(wrapper.text()).toContain('Источник сообщений не подключён')
    expect(wrapper.text()).toContain('На тарифе Start занято 0 из 2 слотов.')
    expect(wrapper.get('img').attributes('src')).toContain('source-disconnected.svg')
    const link = wrapper.get('a')
    expect(link.text()).toBe('Подключить источник')
    expect(JSON.parse(link.attributes('data-to')!)).toEqual({ name: 'onboarding' })
    wrapper.unmount()
  })

  it.each([
    ['CHANNEL', 0, '/onboarding'],
    ['SERVICES', 0, '/settings/integrations'],
    ['CHANNEL', 1, null],
  ] as const)(
    'Radar: nextStep %s, подключений %d → href %s',
    async (nextStep, liveConnections, href) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (request: Request) => {
          const path = new URL(request.url).pathname
          if (path.endsWith('/onboarding'))
            return jsonResponse({
              complete: false,
              nextStep,
              steps: [{ key: 'CHANNEL', required: true, done: liveConnections > 0 }],
              facts: { liveConnections },
            })
          if (path.endsWith('/locations')) return jsonResponse({ items: [] })
          if (path.endsWith('/summary')) return jsonResponse({ openRisks: 0, criticalRisks: 0 })
          if (path.endsWith('/organization'))
            return jsonResponse({
              name: 'A',
              defaultTimezone: 'UTC',
              defaultCurrency: 'RUB',
            })
          if (path.endsWith('/tariff'))
            return jsonResponse({
              assignment: { tariffId: 'START' },
              sourceUsed: 0,
              sourceLimit: 2,
            })
          return jsonResponse({ items: [], nextCursor: null })
        }),
      )
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/radar', name: 'radar', component: RadarPage },
          { path: '/onboarding', name: 'onboarding', component: { template: '<div />' } },
          {
            path: '/settings/integrations',
            name: 'integrations',
            component: { template: '<div />' },
          },
        ],
      })
      await router.push('/radar')
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const wrapper = mount(RadarPage, {
        global: { plugins: [router, [VueQueryPlugin, { queryClient: client }]] },
      })
      try {
        await vi.waitFor(() =>
          expect(wrapper.findAll('a').some((link) => link.text() === 'Продолжить настройку')).toBe(
            true,
          ),
        )
        await vi.waitFor(() => {
          const link = wrapper.findAll('a').find((item) => item.text() === 'Подключить источник')
          if (href) expect(link?.attributes('href')).toBe(href)
          else {
            expect(wrapper.text()).toContain('Сейчас всё под контролем')
            expect(link).toBeUndefined()
          }
        })
      } finally {
        wrapper.unmount()
        client.clear()
      }
    },
  )

  it('источник не подключён, а прав подключать нет: объяснение без кнопки', async () => {
    const wrapper = await mountFeed([], {
      sourceMissing: true,
      canConnectSource: false,
      resumeSourceSetup: true,
    })
    expect(wrapper.text()).toContain('Источник сообщений не подключён')
    expect(wrapper.text()).toContain('подключает владелец организации')
    expect(wrapper.find('a').exists()).toBe(false)
    wrapper.unmount()
  })

  it('есть риски: показывается список, пустое состояние не нужно', async () => {
    const wrapper = await mountFeed([riskDetailFixture], { sourceMissing: true })
    expect(wrapper.text()).not.toContain('Источник сообщений не подключён')
    expect(wrapper.find('ul[aria-label="Список активных рисков"]').exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('лента Radar: подвал после исчерпания пагинации', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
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
  afterEach(() => vi.unstubAllGlobals())

  it('без числа: общая лента и вкладка статуса называют себя исчерпанными по-разному', async () => {
    const all = await mountFeed([riskDetailFixture])
    expect(all.text()).toContain('Это все активные риски по выбранным фильтрам.')
    expect(all.text()).not.toMatch(/Все \d+ активных/)
    expect(all.text()).not.toContain('Показать ещё')
    all.unmount()
    const tab = await mountFeed([riskDetailFixture], { status: 'ACKNOWLEDGED' })
    expect(tab.text()).toContain('Это все риски этой вкладки по выбранным фильтрам.')
    tab.unmount()
  })

  it('пока сервер отдаёт курсор, подвал не показывается, есть «Показать ещё»', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(jsonResponse({ items: [riskDetailFixture], nextCursor: 'page-2' })),
      ),
    )
    const wrapper = mount(RiskFeed, {
      props: { tenantId: 'tenant-a', filters: {}, timeZone: 'UTC' },
      global: {
        plugins: [
          [
            VueQueryPlugin,
            { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          ],
        ],
        stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } },
      },
    })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Показать ещё'), { timeout: 2000 })
    expect(wrapper.text()).not.toContain('Это все')
    wrapper.unmount()
  })
})
