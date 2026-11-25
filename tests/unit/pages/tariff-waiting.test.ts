import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'
import { fetchMe, useSessionStore } from '@/entities/session'
import TariffWaitingPage from '@/pages/onboarding/ui/TariffWaitingPage.vue'
vi.mock('@/entities/session/api/auth-api', () => ({ fetchMe: vi.fn(), logout: vi.fn() }))
const user = {
  id: 'manager',
  email: 'manager@example.test',
  displayName: 'Майя',
  status: 'ACTIVE' as const,
  emailVerifiedAt: null,
  deletionDueAt: null,
  createdAt: '',
  updatedAt: '',
}
let required: boolean
const cleanup: (() => void)[] = []
beforeEach(async () => {
  setActivePinia(createPinia())
  localStorage.clear()
  required = true
  vi.mocked(fetchMe).mockResolvedValue({
    user,
    memberships: [{ tenantId: 't1', organizationName: 'Маяк', role: 'MANAGER' }],
    canCreateOrganization: false,
  })
  await useSessionStore().bootstrap()
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            required,
            assignment: null,
            locationUsed: 0,
            locationLimit: null,
            sourceUsed: 0,
            sourceLimit: null,
            seatUsed: 1,
            seatLimit: null,
          }),
          { headers: { 'Content-Type': 'application/json' } },
        ),
    ),
  )
})
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn())
  vi.unstubAllGlobals()
})
async function open() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['waiting', 'radar', 'workspaces'].map((name) => ({
      name,
      path: `/${name}`,
      component: { template: '<div />' },
    })),
  })
  await router.push('/waiting')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = mount(TariffWaitingPage, {
    global: { plugins: [router, [VueQueryPlugin, { queryClient: client }]] },
  })
  cleanup.push(() => {
    wrapper.unmount()
    client.clear()
  })
  await flushPromises()
  return { wrapper, router }
}
const button = (wrapper: ReturnType<typeof mount>, label: string) =>
  wrapper.findAll('button').find((item) => item.text() === label)!
it('ожидание сохраняет свой контекст и не разрешает назначение менеджеру', async () => {
  const { wrapper, router } = await open()
  expect(wrapper.text()).toContain('Маяк · Менеджер · Майя')
  await button(wrapper, 'Проверить снова').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('waiting')
  expect(wrapper.find('input[name=tariff]').exists()).toBe(false)
  await button(wrapper, 'Сменить компанию').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('workspaces')
})
it('перепроверка продолжает работу только после серверного снятия required', async () => {
  const { wrapper, router } = await open()
  required = false
  await button(wrapper, 'Проверить снова').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('radar')
})
it('потеря членства во время перепроверки ведёт к своему выбору компании', async () => {
  const { wrapper, router } = await open()
  vi.mocked(fetchMe).mockResolvedValue({ user, memberships: [], canCreateOrganization: false })
  await button(wrapper, 'Проверить снова').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Доступ к компании изменился')
  expect(router.currentRoute.value.name).toBe('waiting')
  expect(button(wrapper, 'Проверить снова').attributes('disabled')).toBeDefined()
})
