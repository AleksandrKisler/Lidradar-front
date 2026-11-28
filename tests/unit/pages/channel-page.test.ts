import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/app/router/routes'
import { fetchMe, useSessionStore } from '@/entities/session'
import { ChannelPage } from '@/pages/onboarding'
import { provideOnboardingState } from '@/pages/onboarding/model/state'
import { integrationKeys } from '@/entities/integration'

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
const vk = (phase = 'CHECKING', nextAction = 'WAIT', code: string | null = null) => ({
  id: 'c1',
  provider: 'VK_COMMUNITY',
  name: 'Студия · VK',
  locationId: 'l1',
  status: phase === 'READY' ? 'ACTIVE' : 'DEGRADED',
  lastErrorCode: code,
  vk: {
    phase,
    nextAction,
    generation: 3,
    communityId: '123',
    communityName: 'Community',
    startedAt: user.createdAt,
    settingsCheckedAt: null,
    incomingAt: null,
    outgoingAt: null,
    coverageGaps: [],
  },
})
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await flushPromises()
}
const button = (wrapper: ReturnType<typeof mount>, label: string) =>
  wrapper.findAll('button').find((item) => item.text() === label)!

describe('шаг 5 V2: источники сообщений', () => {
  let list: unknown[]
  let posts: { path: string; body: Record<string, unknown> }[]
  let respond: (request: Request) => Promise<Response>
  let listFailed: boolean
  const disposers: (() => void)[] = []
  beforeEach(async () => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.mocked(fetchMe).mockResolvedValue({
      user,
      memberships: [{ tenantId: 't1', organizationName: 'Студия', role: 'OWNER' }],
      canCreateOrganization: false,
    })
    await useSessionStore().bootstrap()
    list = []
    posts = []
    listFailed = false
    respond = async () => {
      list = [vk()]
      return json({ ...vk(), webhookSecret: null }, 202)
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname
        if (request.method === 'POST') {
          posts.push({ path, body: (await request.clone().json()) as Record<string, unknown> })
          return respond(request)
        }
        if (path === '/api/v1/integrations')
          return listFailed ? json({ error: { code: 'INTERNAL' } }, 500) : json({ items: list })
        if (path.endsWith('/locations'))
          return json({ items: [{ id: 'l1', name: 'Центр', active: true }] })
        if (path.endsWith('/tariffs')) return json({ items: [] })
        if (path.endsWith('/tariff'))
          return json({
            required: true,
            assignment: { tariffId: 'START' },
            sourceUsed: list.length,
            sourceLimit: 2,
            locationUsed: 1,
            locationLimit: 1,
            seatUsed: 1,
            seatLimit: 1,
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
    disposers.splice(0).forEach((dispose) => dispose())
    vi.unstubAllGlobals()
  })
  async function open() {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/onboarding/channel')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = mount(
      defineComponent({
        setup() {
          provideOnboardingState()
          return () => h(ChannelPage)
        },
      }),
      {
        attachTo: document.body,
        global: { plugins: [router, [VueQueryPlugin, { queryClient: client }]] },
      },
    )
    disposers.push(() => {
      wrapper.unmount()
      client.clear()
    })
    await settle()
    return { wrapper, router, client }
  }
  it('VK и Telegram доступны, MAX/WhatsApp выключены, слот читается с сервера', async () => {
    const { wrapper } = await open()
    expect(wrapper.get('h2 .max-md\\:hidden').text()).toBe('Подключение сообщества VK')
    expect(wrapper.get('h2 .md\\:hidden').text()).toBe('Сообщество VK')
    expect(wrapper.get('.source-company').text()).toBe('Студия')
    expect(wrapper.get('.source-tip').attributes('open')).toBeUndefined()
    expect(button(wrapper, 'MAX').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'WhatsApp').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Start').exists()).toBe(true)
    expect(wrapper.get('.source-quota').text()).toContain('0 из 2 слотов')
    expect(wrapper.get('input[name="vkToken"]').attributes('type')).toBe('password')
    expect(wrapper.text()).not.toContain('Callback URL')
    await button(wrapper, 'Telegram').trigger('click')
    expect(wrapper.find('input[name="botToken"]').exists()).toBe(true)
    expect(button(wrapper, 'Подробная инструкция со скриншотами')).toBeDefined()
  })
  it('инструкция Telegram открывает диалог и возвращает фокус в кнопку справки', async () => {
    const { wrapper } = await open()
    await button(wrapper, 'Telegram').trigger('click')
    const trigger = wrapper.get<HTMLButtonElement>('button[aria-haspopup="dialog"]')
    expect(trigger.text()).toBe('Подробная инструкция со скриншотами')
    trigger.element.focus()
    await trigger.trigger('click')

    const body = new DOMWrapper(document.body)
    await vi.waitFor(() => expect(body.find('[role="dialog"]').exists()).toBe(true))
    const dialog = body.get('[role="dialog"]')
    expect(dialog.get('h2').text()).toBe('Подключение бота')
    const close = dialog.get<HTMLButtonElement>('button[aria-label="Закрыть"]')
    close.element.focus()
    await close.trigger('click')
    expect(body.find('[role="dialog"]').exists()).toBe(false)
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger.element))
    expect(posts).toHaveLength(0)
  })

  it('пустой ключ не отправляется; двойной submit создаёт одну команду с выбранной точкой', async () => {
    const { wrapper } = await open()
    await wrapper.get('form').trigger('submit')
    expect(posts).toHaveLength(0)
    await wrapper.get('input[name="vkToken"]').setValue('synthetic-vk-key')
    await Promise.all([
      wrapper.get('form').trigger('submit'),
      wrapper.get('form').trigger('submit'),
    ])
    await settle()
    expect(posts).toHaveLength(1)
    expect(posts[0]!.path).toContain('/VK_COMMUNITY/connect')
    expect(posts[0]!.body).toMatchObject({
      name: 'Студия · VK',
      locationId: 'l1',
      vk: { accessToken: 'synthetic-vk-key' },
    })
    expect(posts[0]!.body.clientRequestId).toEqual(expect.any(String))
    expect(wrapper.text()).toContain('Проверяем подключение')
    expect(button(wrapper, 'Проверяем…').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Перейти в Radar')).toBeUndefined()
    expect(wrapper.html()).not.toContain('synthetic-vk-key')
  })
  it('ожидающий VK сохраняется при переключении на Telegram и после нового открытия', async () => {
    list = [vk()]
    const { wrapper } = await open()
    await button(wrapper, 'Telegram').trigger('click')
    expect(wrapper.text()).toContain('VK ожидает проверки')
    await button(wrapper, 'VK').trigger('click')
    expect(wrapper.text()).toContain('Проверяем подключение')
    const second = await open()
    expect(second.wrapper.text()).toContain('Проверяем подключение')
    expect(posts).toHaveLength(0)
  })
  it('ошибка Long Poll чинится через repair того же подключения без создания второго слота', async () => {
    list = [vk('ACTION_REQUIRED', 'CHECK_VK_SETTINGS', 'VK_LONG_POLL_DISABLED')]
    const { wrapper } = await open()
    expect(wrapper.text()).toContain('Long Poll API выключен')
    respond = async () => {
      list = [vk('READY', 'NONE')]
      return json(vk('READY', 'NONE'), 202)
    }
    await button(wrapper, 'Проверить снова').trigger('click')
    await settle()
    expect(posts).toHaveLength(1)
    expect(posts[0]!.path).toBe('/api/v1/integrations/c1/repair')
    expect(posts[0]!.body.expectedGeneration).toBe(3)
    expect(wrapper.text()).toContain('VK ответил на первый запрос')
    expect(button(wrapper, 'Перейти в Radar')).toBeDefined()
  })
  it('замена ключа требует новый секрет и отправляет его только в repair', async () => {
    list = [vk('ACTION_REQUIRED', 'REPLACE_ACCESS_TOKEN', 'VK_PERMISSIONS_REQUIRED')]
    const { wrapper } = await open()
    expect(wrapper.text()).toContain('Ключу не хватает прав')
    const save = button(wrapper, 'Сохранить и проверить')
    expect(save.element.closest('.onboarding-actions')).not.toBeNull()
    expect(wrapper.text()).toContain('Дополнительный слот не потребуется')
    await save.trigger('click')
    expect(posts).toHaveLength(0)
    await wrapper.get('input[name="vkReplacementToken"]').setValue('synthetic-replacement')
    await save.trigger('click')
    await settle()
    expect(posts[0]!.body).toMatchObject({
      expectedGeneration: 3,
      vk: { accessToken: 'synthetic-replacement' },
    })
    expect(wrapper.html()).not.toContain('synthetic-replacement')
  })
  it('READY без ACTIVE не объявляется успешным подключением', async () => {
    list = [{ ...vk('READY', 'NONE'), status: 'ERROR' }]
    const { wrapper } = await open()
    expect(button(wrapper, 'Перейти в Radar')).toBeUndefined()
    expect(button(wrapper, 'Подключу позже')).toBeDefined()
  })
  it('неизвестный результат сохраняет прежний clientRequestId и очищает секрет', async () => {
    respond = async () => {
      throw new TypeError('network')
    }
    const { wrapper } = await open()
    await wrapper.get('input[name="vkToken"]').setValue('synthetic-key')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(wrapper.get('input[name="vkToken"]').element).toHaveProperty('value', '')
    expect(wrapper.text()).toContain('Ответ подключения не получен')
    expect(wrapper.get('input[name="connectionName"]').attributes('disabled')).toBeDefined()
    await wrapper.get('input[name="vkToken"]').setValue('synthetic-key')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(posts).toHaveLength(2)
    expect(posts[1]!.body.clientRequestId).toBe(posts[0]!.body.clientRequestId)
  })

  it('202 остаётся проверкой, пока список не подтвердит готовность; повторное создание недоступно', async () => {
    respond = async () => json({ ...vk('READY', 'NONE'), webhookSecret: null }, 202)
    const { wrapper, client } = await open()
    await wrapper.get('input[name="vkToken"]').setValue('synthetic-key')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(wrapper.text()).toContain('Проверяем подключение')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(button(wrapper, 'Перейти в Radar')).toBeUndefined()
    list = [vk('READY', 'NONE')]
    await client.invalidateQueries({ queryKey: integrationKeys.list('t1') })
    await settle()
    expect(wrapper.text()).toContain('Подключено')
    expect(button(wrapper, 'Перейти в Radar')).toBeDefined()
    expect(posts).toHaveLength(1)
  })
  it.each(['роль', 'организация'])(
    'при изменении контекста (%s) поздний ответ не публикуется, старый ключ не восстанавливается',
    async (change) => {
      let resolve!: (value: Response) => void
      respond = () =>
        new Promise((done) => {
          resolve = done
        })
      const { wrapper } = await open()
      await button(wrapper, 'Telegram').trigger('click')
      await wrapper.get('input[name="botToken"]').setValue('synthetic-telegram-draft')
      await button(wrapper, 'VK').trigger('click')
      await wrapper.get('input[name="vkToken"]').setValue('synthetic-key')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
      const session = useSessionStore()
      const owner = { tenantId: 't1', organizationName: 'Студия', role: 'OWNER' as const }
      if (change === 'роль') {
        session.memberships = [{ ...owner, role: 'MANAGER' }]
        await settle()
        expect(wrapper.text()).toContain('Источник подключает владелец')
        session.memberships = [owner]
      } else {
        session.memberships = [owner, { ...owner, tenantId: 't2' }]
        expect(session.selectTenant('t2')).toBe(true)
      }
      await settle()
      resolve(json({ ...vk('READY', 'NONE'), webhookSecret: null }, 202))
      await settle()
      expect(wrapper.text()).not.toContain('Подключено')
      expect(wrapper.get('input[name="vkToken"]').element).toHaveProperty('value', '')
      await button(wrapper, 'Telegram').trigger('click')
      expect(wrapper.get('input[name="botToken"]').element).toHaveProperty('value', '')
      expect(posts).toHaveLength(1)
    },
  )
  it('условия открываются без записи; отмена предупреждения сохраняет ключ и возвращает фокус', async () => {
    const { wrapper, router } = await open()
    const token = wrapper.get('input[name="vkToken"]')
    await token.setValue('synthetic-key')
    const trigger = button(wrapper, 'Start')
    await trigger.trigger('click')
    await settle()
    const portalButton = (label: string) =>
      [...document.body.querySelectorAll('button')].find(
        (element) => element.textContent?.trim() === label,
      )!
    expect(document.body.textContent).toContain('Это действующий тариф компании.')
    portalButton('Назад к выбору тарифов').click()
    await settle()
    expect(document.body.textContent).toContain(
      'Несохранённые данные подключения VK будут сброшены.',
    )
    portalButton('Остаться').click()
    await settle()
    expect(token.element).toHaveProperty('value', 'synthetic-key')
    expect(document.activeElement).toBe(trigger.element)
    expect(posts).toHaveLength(0)
    expect(router.currentRoute.value.name).toBe('onboarding-channel')
  })
  it('подтверждение перечисляет черновики обеих вкладок и уходит к тарифу без мутации связи', async () => {
    list = [vk('ACTION_REQUIRED', 'REPLACE_ACCESS_TOKEN', 'VK_PERMISSIONS_REQUIRED')]
    const { wrapper, router } = await open()
    await button(wrapper, 'Telegram').trigger('click')
    await wrapper.get('input[name="botToken"]').setValue('synthetic-telegram-draft')
    await button(wrapper, 'VK').trigger('click')
    const token = wrapper.get('input[name="vkReplacementToken"]')
    await token.setValue('synthetic-key')
    await button(wrapper, 'Start').trigger('click')
    await settle()
    const portalButton = (label: string) =>
      [...document.body.querySelectorAll('button')].find(
        (element) => element.textContent?.trim() === label,
      )!
    portalButton('Назад к выбору тарифов').click()
    await settle()
    expect(document.body.textContent).toContain(
      'Несохранённые данные подключения VK и Telegram будут сброшены.',
    )
    const removeGuard = router.beforeEach((to) =>
      to.name === 'onboarding-plan' ? false : undefined,
    )
    portalButton('Сбросить и вернуться').click()
    await settle()
    expect(token.element).toHaveProperty('value', 'synthetic-key')
    expect(router.currentRoute.value.name).toBe('onboarding-channel')
    removeGuard()
    portalButton('Сбросить и вернуться').click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/onboarding/plan?from=channel'),
    )
    expect(token.element).toHaveProperty('value', '')
    expect(posts).toHaveLength(0)
    expect(list).toHaveLength(1)
  })
  it('сбой чтения не превращается в успешное состояние; skip ведёт в Radar', async () => {
    listFailed = true
    const { wrapper, router } = await open()
    expect(wrapper.text()).toContain('Не удалось проверить подключение')
    expect(wrapper.find('form').exists()).toBe(false)
    await button(wrapper, 'Подключу позже').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('radar'), { timeout: 3000 })
  })
})
