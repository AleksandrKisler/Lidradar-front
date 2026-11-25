import { describe, expect, it } from 'vitest'
import {
  createMemoryHistory,
  createRouter,
  isNavigationFailure,
  NavigationFailureType,
  type RouteLocationNormalized,
  type RouteRecordRaw,
} from 'vue-router'
import {
  accountAfterComparison,
  accountComparisonLocation,
  accountLocation,
  accountOriginLocation,
  hasAccountComparison,
} from '@/shared/lib'
import { resolveAccess } from '@/app/router/guards'
import { routes } from '@/app/router/routes'

/**
 * Маршруты безопасности учётной записи (ADR 0058). Ссылки из писем открывают в любом браузере, с сессией и
 * без неё, а запрос письма сброса доступен только гостю.
 */

function flatten(list: RouteRecordRaw[]): RouteRecordRaw[] {
  return list.flatMap((item) => [item, ...flatten(item.children ?? [])])
}
const byName = (name: string) => flatten(routes).find((item) => item.name === name)

function route(fullPath: string, meta: RouteLocationNormalized['meta']): RouteLocationNormalized {
  return { fullPath, meta } as RouteLocationNormalized
}

type SessionView = Parameters<typeof resolveAccess>[1]
const guest: SessionView = {
  status: 'guest',
  isAuthenticated: false,
  memberships: [],
  hasTenant: false,
  canCreateOrganization: false,
}
const signedIn: SessionView = {
  status: 'authenticated',
  isAuthenticated: true,
  memberships: [],
  hasTenant: false,
  canCreateOrganization: false,
}

describe('маршруты безопасности учётной записи', () => {
  it('ссылки из писем открыты и гостю, и вошедшему, даже без организации', () => {
    for (const name of ['reset-password', 'verify-email']) {
      const meta = byName(name)?.meta ?? {}
      expect(meta.access, name).toBe('open')
      expect(resolveAccess(route(`/${name}`, meta), guest), name).toBe(true)
      expect(resolveAccess(route(`/${name}`, meta), signedIn), name).toBe(true)
    }
  })

  it('запрос письма сброса доступен только гостю', () => {
    const meta = byName('forgot-password')?.meta ?? {}
    expect(meta.access).toBe('guest')
    expect(resolveAccess(route('/forgot-password', meta), guest)).toBe(true)
    expect(resolveAccess(route('/forgot-password', meta), signedIn)).toEqual({ name: 'radar' })
  })

  it('перенаправляет прежний маршрут на сеансовый аккаунт без права роли', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    const targets: RouteLocationNormalized[] = []
    router.beforeEach((to) => {
      targets.push(to)
      return false
    })
    // До загрузки views guard получает уже разрешённый редирект.
    const result = await router.push('/settings/account')
    expect(isNavigationFailure(result, NavigationFailureType.aborted)).toBe(true)
    expect(targets).toHaveLength(1)
    const target = targets[0]!
    expect(target.redirectedFrom?.fullPath).toBe('/settings/account')
    expect(target.fullPath).toBe('/account')
    expect(target.meta.access).toBe('session')
    expect(target.meta.permission).toBeUndefined()
  })

  it('страницы ссылок не требуют сессии и не записывают путь возврата с токеном', () => {
    // Токен лежит во фрагменте, который в `fullPath` гостевого перехода на вход не попадает.
    for (const name of ['reset-password', 'verify-email']) {
      const meta = byName(name)?.meta ?? {}
      expect(resolveAccess(route(`/${name}#token=abc`, meta), guest)).toBe(true)
    }
  })

  it('«Аккаунт и данные» доступен вошедшему без организации и закрыт гостю (ADR 0059)', () => {
    const meta = byName('account')?.meta ?? {}
    expect(meta.access).toBe('session')
    expect(meta.permission).toBeUndefined()
    expect(resolveAccess(route('/account', meta), signedIn)).toBe(true)
    expect(resolveAccess(route('/account', meta), guest)).toEqual({
      name: 'login',
      query: { redirect: '/account' },
    })
  })
})

describe('возврат из аккаунта', () => {
  const identity = { userId: 'account-a', tenantId: 'tenant-a' }

  it('сохраняет только параметры раздела и того же пользователя и tenant через сравнение', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push(
      accountLocation(
        router.resolve('/analytics?tab=payments&from=2026-11-01&token=secret#secret'),
        identity,
      ),
    )
    const verifiedOrigin = () => accountOriginLocation(router, identity, () => true)
    expect(router.resolve(verifiedOrigin()).fullPath).toBe(
      '/analytics?tab=payments&from=2026-11-01',
    )
    await router.push(accountComparisonLocation(router, identity))
    expect(hasAccountComparison(router, identity)).toBe(true)
    expect(hasAccountComparison(router, { ...identity, tenantId: 'tenant-b' })).toBe(false)
    await router.replace(accountAfterComparison(router))
    expect(router.resolve(verifiedOrigin()).fullPath).toBe(
      '/analytics?tab=payments&from=2026-11-01',
    )
    expect(accountOriginLocation(router, identity, () => false)).toEqual({ name: 'workspaces' })
    expect(accountOriginLocation(router, { ...identity, userId: 'account-b' }, () => true)).toEqual(
      { name: 'workspaces' },
    )
  })

  it.each(['/settings/account', '/account', '/settings/tariff', '/invitations/accept'])(
    'не возвращается на %s',
    async (path) => {
      const router = createRouter({ history: createMemoryHistory(), routes })
      await router.push(accountLocation(router.resolve(path), identity))
      expect(accountOriginLocation(router, identity, () => true)).toEqual({ name: 'workspaces' })
    },
  )
})
