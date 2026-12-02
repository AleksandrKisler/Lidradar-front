import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, Teleport } from 'vue'
import { createPinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter, onBeforeRouteLeave, RouterView } from 'vue-router'
import { fetchMe, logout, useSessionStore, type AuthMeResponse } from '@/entities/session'
import { useWorkspaceSwitchGuard } from '@/features/select-workspace'
import { useShellWorkspaceTransition } from '@/app/layouts/use-shell-workspace-transition'

vi.mock('@/entities/session/api/auth-api', () => ({
  fetchMe: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
}))

const identity: AuthMeResponse = {
  user: {
    id: 'u',
    email: 'tester@example.test',
    displayName: 'Пользователь',
    status: 'ACTIVE',
    emailVerifiedAt: null,
    deletionDueAt: null,
    createdAt: '',
    updatedAt: '',
  },
  memberships: [
    { tenantId: 'a', organizationName: 'Студия «Блик»', role: 'OWNER' },
    { tenantId: 'b', organizationName: 'Кофейня «Зерно»', role: 'MANAGER' },
  ],
  canCreateOrganization: false,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((finish) => {
    resolve = finish
  })
  return { promise, resolve }
}

const wrappers: VueWrapper[] = []
const clients: QueryClient[] = []
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  clients.splice(0).forEach((client) => client.clear())
  localStorage.clear()
  vi.restoreAllMocks()
})

async function setup({
  path = '/risk/a-risk?locationId=a-location',
  guard = () => true,
}: {
  path?: string
  guard?: () => boolean | Promise<boolean>
} = {}) {
  vi.mocked(fetchMe).mockImplementation(async () => structuredClone(identity))
  vi.mocked(logout).mockResolvedValue(undefined)
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  await session.bootstrap()
  session.selectTenant('a')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: false } },
  })
  clients.push(queryClient)
  const outletLeaveGuard = vi.fn(() => true)
  const outlet = {
    setup() {
      const tenant = session.tenantId
      useWorkspaceSwitchGuard(guard)
      onBeforeRouteLeave(outletLeaveGuard)
      return () => [
        h('article', { 'data-page-tenant': tenant }, tenant ?? ''),
        h(Teleport, { to: 'body' }, h('aside', { 'data-overlay-tenant': tenant })),
      ]
    },
  }
  let transition!: ReturnType<typeof useShellWorkspaceTransition>
  const shell = defineComponent({
    setup() {
      transition = useShellWorkspaceTransition({
        accountComparison: computed(() => router.currentRoute.value.query.from === 'account'),
      })
      return () =>
        h('main', { id: 'main', tabindex: -1 }, [
          transition.outletBlocked.value ? h('p', 'Переход') : h(RouterView),
        ])
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: shell,
        children: [
          { name: 'radar', path: 'radar', component: outlet },
          { name: 'risk', path: 'risk/:id', component: outlet },
        ],
      },
      { path: '/workspaces', name: 'workspaces', component: { render: () => h('p', 'Список') } },
    ],
  })
  await router.push(path)
  const wrapper = mount(RouterView, {
    attachTo: document.body,
    global: { plugins: [router, pinia, [VueQueryPlugin, { queryClient }]] },
  })
  wrappers.push(wrapper)
  return { session, queryClient, router, wrapper, transition, outletLeaveGuard }
}

describe('встроенный переход рабочего пространства', () => {
  it('запирает повтор при ожидании guard, unmount и навигации; удаляет A до commit и поздний A не возвращается', async () => {
    const confirmation = deferred<boolean>()
    const guard = vi.fn(() => confirmation.promise)
    const { session, queryClient, router, wrapper, transition, outletLeaveGuard } = await setup({
      guard,
    })
    const lateReply = deferred<string>()
    const enteredQuery = deferred<AbortSignal>()
    const queryKey = ['tenant', 'a', 'late']
    const lateQuery = queryClient
      .fetchQuery({
        queryKey,
        queryFn: ({ signal }) => {
          enteredQuery.resolve(signal)
          return lateReply.promise
        },
      })
      .catch(() => undefined)
    const signal = await enteredQuery.promise
    queryClient.setQueryData(['tenant', 'a', 'cached'], 'a')
    queryClient.setQueryData(['tenant', 'b', 'cached'], 'b')
    const gate = deferred<void>()
    const routeStarted = deferred<void>()
    const selection = vi.spyOn(session, 'selectTenant')
    const replace = vi.spyOn(router, 'replace')
    router.beforeEach(async () => {
      routeStarted.resolve()
      await gate.promise
    })

    const result = transition.selectWorkspace('b')
    expect(transition.busy.value).toBe(true)
    expect(wrapper.find('[data-page-tenant="a"]').exists()).toBe(true)
    expect(document.querySelector('[data-overlay-tenant="a"]')).not.toBeNull()
    expect(await transition.selectWorkspace('b')).toBe(false)
    expect(guard).toHaveBeenCalledOnce()

    confirmation.resolve(true)
    await routeStarted.promise
    expect(transition.outletBlocked.value).toBe(true)
    expect(wrapper.find('article').exists()).toBe(false)
    expect(document.querySelector('[data-overlay-tenant]')).toBeNull()
    expect(session.tenantId).toBe('b')
    expect(session.role).toBe('MANAGER')
    expect(signal.aborted).toBe(true)
    expect(queryClient.getQueryData(['tenant', 'a', 'cached'])).toBeUndefined()
    expect(queryClient.getQueryData(['tenant', 'b', 'cached'])).toBe('b')
    expect(await transition.selectWorkspace('a')).toBe(false)
    expect(await transition.retry()).toBe(false)

    lateReply.resolve('Старые данные')
    await lateQuery
    gate.resolve()
    expect(await result).toBe(true)
    expect(wrapper.find('[data-page-tenant="b"]').exists()).toBe(true)
    expect(queryClient.getQueryData(queryKey)).toBeUndefined()
    expect(outletLeaveGuard).not.toHaveBeenCalled()
    expect(guard).toHaveBeenCalledOnce()
    expect(selection).toHaveBeenCalledExactlyOnceWith('b')
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'radar' })
    expect(router.currentRoute.value.fullPath).toBe('/radar')
    expect(document.activeElement?.id).toBe('main')
  })

  it('отмена guard и выбор текущего пространства сохраняют outlet и кеш A', async () => {
    const guard = vi.fn(() => false)
    const { queryClient, router, session, wrapper, transition } = await setup({ guard })
    const replace = vi.spyOn(router, 'replace')
    queryClient.setQueryData(['tenant', 'a', 'cached'], 'a')
    const firstPage = wrapper.get('article').element
    expect(await transition.selectWorkspace('a')).toBe(true)
    expect(await transition.selectWorkspace('missing')).toBe(false)
    expect(guard).not.toHaveBeenCalled()
    expect(await transition.selectWorkspace('b')).toBe(false)
    expect(guard).toHaveBeenCalledOnce()
    expect(session.tenantId).toBe('a')
    expect(wrapper.get('article').element).toBe(firstPage)
    expect(queryClient.getQueryData(['tenant', 'a', 'cached'])).toBe('a')
    expect(replace).not.toHaveBeenCalled()
  })

  it('после остановки запросов перепроверяет членство B и раскрывает прежний A', async () => {
    const { session, router, queryClient, transition, wrapper } = await setup()
    const cancel = deferred<void>()
    const enteredCancel = deferred<void>()
    vi.spyOn(queryClient, 'cancelQueries').mockImplementation(() => {
      enteredCancel.resolve()
      return cancel.promise
    })
    const remove = vi.spyOn(queryClient, 'removeQueries')
    const replace = vi.spyOn(router, 'replace')
    const result = transition.selectWorkspace('b')
    await enteredCancel.promise
    expect(wrapper.find('article').exists()).toBe(false)
    session.memberships = session.memberships.filter((membership) => membership.tenantId === 'a')
    cancel.resolve()
    expect(await result).toBe(false)
    await flushPromises()
    expect(wrapper.get('article').attributes('data-page-tenant')).toBe('a')
    expect(session.tenantId).toBe('a')
    expect(remove).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('после abort и route exception повторяет только открытие уже выбранной B', async () => {
    const guard = vi.fn(() => true)
    const { session, router, wrapper, transition } = await setup({ guard })
    const failure = new Error('Ошибка загрузки маршрута')
    let attempt = 0
    router.onError(() => undefined)
    router.beforeEach(() => {
      attempt += 1
      if (attempt === 1) return false
      if (attempt === 2) throw failure
      return true
    })
    const selection = vi.spyOn(session, 'selectTenant')
    const replace = vi.spyOn(router, 'replace')

    expect(await transition.selectWorkspace('b')).toBe(false)
    expect(transition.outletBlocked.value).toBe(true)
    expect(transition.routeError.value).toBeTruthy()
    expect(session.tenantId).toBe('b')
    expect(wrapper.find('article').exists()).toBe(false)
    expect(await transition.selectWorkspace('a')).toBe(false)

    await session.refresh()
    expect(await transition.retry()).toBe(false)
    expect(transition.routeError.value).toBe(failure)
    expect(await transition.retry()).toBe(true)
    expect(transition.routeError.value).toBeNull()
    expect(wrapper.get('article').attributes('data-page-tenant')).toBe('b')
    expect(guard).toHaveBeenCalledOnce()
    expect(selection).toHaveBeenCalledExactlyOnceWith('b')
    expect(replace.mock.calls).toEqual([
      [{ name: 'radar' }],
      [{ name: 'radar' }],
      [{ name: 'radar' }],
    ])
  })

  it('на чистом Radar принимает duplicate, начинает с верхней позиции и открывает свежий outlet', async () => {
    const { router, wrapper, transition } = await setup({ path: '/radar' })
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    const replace = vi.spyOn(router, 'replace')
    const firstPage = wrapper.get('article').element
    expect(await transition.selectWorkspace('b')).toBe(true)
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'radar' })
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 0, left: 0, behavior: 'instant' })
    expect(wrapper.get('article').element).not.toBe(firstPage)
    expect(wrapper.get('article').attributes('data-page-tenant')).toBe('b')
  })

  it('из сравнения выполняет один replace в /workspaces', async () => {
    const { router, session, transition } = await setup({ path: '/risk/a-risk?from=account' })
    const replace = vi.spyOn(router, 'replace')
    expect(await transition.selectWorkspace('b')).toBe(true)
    expect(session.tenantId).toBe('b')
    expect(router.currentRoute.value.fullPath).toBe('/workspaces')
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'workspaces' })
  })

  it('перепроверяет поколение при восстановлении той же личности после завершения сессии', async () => {
    const confirmation = deferred<boolean>()
    const { router, session, transition } = await setup({ guard: () => confirmation.promise })
    const replace = vi.spyOn(router, 'replace')
    const result = transition.selectWorkspace('b')

    session.markExpired()
    await session.refresh()
    expect(session.user?.id).toBe(identity.user.id)
    expect(session.tenantId).toBe('a')
    confirmation.resolve(true)
    expect(await result).toBe(false)
    expect(session.tenantId).toBe('a')
    expect(replace).not.toHaveBeenCalled()
  })

  it('если logout начался после commit, B остаётся закрытым даже при завершившемся replace', async () => {
    const { router, session, wrapper, transition } = await setup()
    const routeEntered = deferred<void>()
    const finishNavigation = deferred<void>()
    router.beforeEach(async () => {
      routeEntered.resolve()
      await finishNavigation.promise
    })
    const finishLogout = deferred<void>()
    vi.mocked(logout).mockReturnValue(finishLogout.promise)
    const result = transition.selectWorkspace('b')
    await routeEntered.promise
    const loggedOut = session.logout()
    expect(session.isLoggingOut).toBe(true)
    finishNavigation.resolve()
    expect(await result).toBe(false)
    expect(transition.outletBlocked.value).toBe(true)
    expect(wrapper.find('article').exists()).toBe(false)
    expect(await transition.retry()).toBe(false)

    finishLogout.resolve()
    await loggedOut
    expect(session.isAuthenticated).toBe(false)
    expect(wrapper.find('article').exists()).toBe(false)
  })
})
