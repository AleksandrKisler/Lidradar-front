import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { installGuards } from '@/app/router/guards'
import { routes } from '@/app/router/routes'
import { fetchMe, useSessionStore } from '@/entities/session'
import {
  canVisitOnboardingStep,
  nextOnboardingStep,
  type OnboardingFacts,
} from '@/pages/onboarding'

vi.mock('@/entities/session/api/auth-api', () => ({ fetchMe: vi.fn(), logout: vi.fn() }))

const steps = ['ORGANIZATION', 'TARIFF', 'LOCATION', 'SERVICES', 'CHANNEL'] as const
const user = {
  id: 'user',
  email: 'owner@example.test',
  displayName: 'Владелец',
  status: 'ACTIVE' as const,
  emailVerifiedAt: null,
  deletionDueAt: null,
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
}

function facts(required: boolean, done: readonly string[]): OnboardingFacts {
  return {
    status: {
      steps: steps.map((key) => ({
        key,
        required: key !== 'TARIFF' || required,
        done: done.includes(key),
      })),
      nextStep: null,
      complete: false,
      computedAt: user.createdAt,
      facts: {
        activeLocations: 1,
        locationsWithSchedule: 1,
        activeServices: 0,
        connections: 0,
        liveConnections: 0,
        telegramLinked: false,
      },
    },
    tariff: {
      required,
      assignment: null,
      locationUsed: 0,
      locationLimit: null,
      seatUsed: 0,
      seatLimit: null,
      sourceUsed: 0,
      sourceLimit: null,
    },
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function load(
  path: string,
  read: (request: Request) => Promise<Response>,
  role: 'OWNER' | 'MANAGER' = 'OWNER',
) {
  vi.mocked(fetchMe).mockResolvedValue({
    user,
    memberships: [{ tenantId: 'tenant', organizationName: 'Компания', role }],
    canCreateOrganization: false,
  })
  vi.stubGlobal('fetch', vi.fn(read))
  const router = createRouter({ history: createMemoryHistory(), routes })
  installGuards(router)
  await router.push(path)
  const wrapper = mount(RouterView, {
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
  await flushPromises()
  return { router, wrapper }
}

describe('серверный вход в мастер', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('редиректит с 03–05 к тарифу, даже если более поздние шаги уже завершены', () => {
    const value = facts(true, ['ORGANIZATION', 'LOCATION', 'SERVICES', 'CHANNEL'])
    expect(nextOnboardingStep(value)).toBe('TARIFF')
    expect(steps.slice(2).map((step) => canVisitOnboardingStep(value, step))).toEqual([
      false,
      false,
      false,
    ])
  })

  it('оставляет ранние завершённые шаги и первый незавершённый, сохраняя существующий CHANNEL', () => {
    const value = facts(false, ['ORGANIZATION', 'LOCATION'])
    expect(nextOnboardingStep(value)).toBe('SERVICES')
    expect(steps.map((step) => canVisitOnboardingStep(value, step))).toEqual([
      true,
      true,
      true,
      true,
      false,
    ])
    const connected = facts(false, ['ORGANIZATION', 'LOCATION', 'CHANNEL'])
    expect(nextOnboardingStep(connected)).toBe('SERVICES')
    expect(canVisitOnboardingStep(connected, 'CHANNEL')).toBe(true)
  })

  it.each(['OWNER', 'MANAGER'] as const)(
    'прямой URL 05 перенаправляет %s в обязательный тариф',
    async (role) => {
      const value = facts(true, ['ORGANIZATION', 'LOCATION', 'SERVICES'])
      const read = vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname
        if (path.endsWith('/organization/onboarding')) return json(value.status)
        if (path.endsWith('/organization/tariff')) return json(value.tariff)
        if (path.endsWith('/organization/tariffs')) return json({ items: [] })
        return json({})
      })
      const { router, wrapper } = await load('/onboarding/channel', read, role)
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-plan'))
      if (role === 'MANAGER') {
        await vi.waitFor(() => expect(wrapper.text()).toContain('Ожидаем решения владельца'))
        expect(wrapper.text()).toContain('Сменить компанию')
        expect(wrapper.text()).toContain('Выйти')
      }
      expect(read.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)
      wrapper.unmount()
    },
  )

  it('на 05 ошибка чтения скрывает форму, retry читает GET и возвращает к незавершённым услугам', async () => {
    const value = facts(false, ['ORGANIZATION', 'LOCATION'])
    const read = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname
      if (path.endsWith('/organization/onboarding')) {
        if (statusReads++ === 0) return json({ code: 'UNAVAILABLE' }, 503)
        return json(value.status)
      }
      if (path.endsWith('/organization/tariff')) return json(value.tariff)
      return json({ items: [] })
    })
    let statusReads = 0
    const { router, wrapper } = await load('/onboarding/channel', read)
    await vi.waitFor(() =>
      expect(wrapper.get('.onboarding-read-error [role="alert"] h2').text()).toBe(
        'Не удалось загрузить данные',
      ),
    )
    expect(wrapper.find('#onboarding-source-form').exists()).toBe(false)
    const retry = wrapper.get('.onboarding-read-error button')
    expect(retry.text()).toBe('Повторить загрузку')
    expect(retry.classes()).toContain('bg-brand')
    expect(statusReads).toBe(1)
    await retry.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('onboarding-services'))
    expect(statusReads).toBeGreaterThan(1)
    expect(read.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)
    wrapper.unmount()
  })

  it('игнорирует ответ предыдущего пользователя в той же компании', async () => {
    const value = facts(false, ['ORGANIZATION', 'LOCATION', 'SERVICES'])
    const blocked = facts(true, ['ORGANIZATION', 'LOCATION', 'SERVICES'])
    let release: ((response: Response) => void) | undefined
    let oldSignal: AbortSignal | undefined
    const read = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname
      if (path.endsWith('/organization/onboarding')) return json(value.status)
      if (path.endsWith('/organization/tariff')) {
        if (!release) {
          oldSignal = request.signal
          return new Promise<Response>((resolve) => {
            release = resolve
          })
        }
        return json(value.tariff)
      }
      return json({ items: [] })
    })
    const { router, wrapper } = await load('/onboarding/channel', read)
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    useSessionStore().user = { ...user, id: 'another-user' }
    await vi.waitFor(() => expect(wrapper.find('#onboarding-source-form').exists()).toBe(true))
    expect(oldSignal?.aborted).toBe(true)
    release?.(json(blocked.tariff))
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('onboarding-channel')
    wrapper.unmount()
  })
})
