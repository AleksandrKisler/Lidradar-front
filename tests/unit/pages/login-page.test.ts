import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import LoginPage from '@/pages/login/ui/LoginPage.vue'

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  query: {} as Record<string, string>,
  status: vi.fn(),
  session: { tenantId: 'tenant-1' as string | null, can: vi.fn(), signOutReason: null },
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: mocks.query }),
  useRouter: () => ({ replace: mocks.replace }),
}))
vi.mock('@/entities/session', () => ({ useSessionStore: () => mocks.session }))
vi.mock('@/entities/organization', () => ({ fetchOnboardingStatus: mocks.status }))

function render() {
  return mount(LoginPage, {
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        LoginForm: {
          template: '<button data-testid="signed-in" @click="$emit(\'success\')">Войти</button>',
        },
      },
    },
  })
}

describe('LoginPage: продолжение после подтверждённого входа', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.query = {}
    mocks.session.tenantId = 'tenant-1'
    mocks.session.can.mockReturnValue(true)
    mocks.status.mockResolvedValue({ complete: false })
    mocks.replace.mockResolvedValue(undefined)
  })

  it('возвращает владельца в незавершённый мастер', async () => {
    const wrapper = render()
    await wrapper.get('[data-testid="signed-in"]').trigger('click')
    await flushPromises()
    expect(mocks.status).toHaveBeenCalledWith('tenant-1')
    expect(mocks.replace).toHaveBeenCalledWith({ name: 'onboarding' })
  })

  it('сохраняет явный безопасный путь возврата', async () => {
    mocks.query = { redirect: '/analytics?tab=payments' }
    const wrapper = render()
    await wrapper.get('[data-testid="signed-in"]').trigger('click')
    await flushPromises()
    expect(mocks.status).not.toHaveBeenCalled()
    expect(mocks.replace).toHaveBeenCalledWith('/analytics?tab=payments')
  })

  it('не запрашивает мастер для приглашённого участника', async () => {
    mocks.session.can.mockReturnValue(false)
    const wrapper = render()
    await wrapper.get('[data-testid="signed-in"]').trigger('click')
    await flushPromises()
    expect(mocks.status).not.toHaveBeenCalled()
    expect(mocks.replace).toHaveBeenCalledWith({ name: 'radar' })
  })

  it('после завершённой настройки открывает Radar', async () => {
    mocks.status.mockResolvedValue({ complete: true })
    const wrapper = render()
    await wrapper.get('[data-testid="signed-in"]').trigger('click')
    await flushPromises()
    expect(mocks.replace).toHaveBeenCalledWith({ name: 'radar' })
  })

  it('сбой проверки не выдаёт за завершение и позволяет повторить без повторного входа', async () => {
    mocks.status.mockRejectedValueOnce(new Error('offline'))
    const wrapper = render()
    await wrapper.get('[data-testid="signed-in"]').trigger('click')
    await flushPromises()
    expect(mocks.replace).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Не удалось проверить настройку')
    expect(wrapper.find('[data-testid="signed-in"]').exists()).toBe(false)
    const retry = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Повторить проверку')!
    await retry.trigger('click')
    await flushPromises()
    expect(mocks.status).toHaveBeenCalledTimes(2)
    expect(mocks.replace).toHaveBeenCalledWith({ name: 'onboarding' })
  })
})
