import type { HistoryState, RouteLocationResolved, RouteLocationRaw, Router } from 'vue-router'

/**
 * Безопасный путь возврата после входа.
 *
 * Значение приходит из query-параметра `redirect`, то есть из адресной
 * строки, и не может считаться доверенным: принимаются только внутренние
 * пути приложения. Абсолютные URL, схемы и protocol-relative ссылки
 * (`//evil.test`) отбрасываются, чтобы исключить open redirect.
 */
export function sanitizeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null
  if (hasControlCharacters(trimmed)) return null
  return trimmed
}

/** Управляющие символы (включая переводы строк) в пути — признак подделки адреса. */
function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/** Only route inputs used by the source screen are kept in the history entry. */
const sources: Record<string, { params?: string[]; query?: string[] }> = {
  radar: { query: ['status', 'severity', 'riskType', 'locationId'] },
  risk: { params: ['riskId'], query: ['returnTo'] },
  conversations: { query: ['search', 'withRisk', 'locationId', 'connectionId', 'status'] },
  conversation: {
    params: ['conversationId'],
    query: ['search', 'withRisk', 'locationId', 'connectionId', 'status', 'riskReturn', 'returnTo'],
  },
  analytics: { query: ['tab', 'from', 'to'] },
  integrations: {},
  sandbox: {},
  settings: {},
  'settings-company': {},
  'settings-services': {},
  'settings-notifications': {},
  'settings-team': {},
  'settings-privacy': {},
  'onboarding-company': { query: ['company', 'new'] },
  'onboarding-plan': { query: ['from'] },
  'onboarding-location': {},
  'onboarding-services': {},
  'onboarding-channel': {},
}

type Identity = { userId: string | null; tenantId: string | null }
type Source = {
  name: string
  params: Record<string, string>
  query: Record<string, string>
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function allowedValues(value: unknown, allowed: string[] = []): Record<string, string> {
  const input = record(value)
  return Object.fromEntries(
    allowed.flatMap((key) => {
      const item = input[key]
      return typeof item === 'string' && item.length <= 1024 ? [[key, item]] : []
    }),
  )
}

function sourceFrom(value: unknown): Source | null {
  const { name, params, query } = record(value)
  if (typeof name !== 'string' || !Object.hasOwn(sources, name)) return null
  const config = sources[name]!
  const filteredQuery = allowedValues(query, config.query)
  for (const key of ['returnTo', 'riskReturn']) {
    if (key in filteredQuery) {
      const value = sourcePath(filteredQuery[key])
      if (value) filteredQuery[key] = value
      else delete filteredQuery[key]
    }
  }
  return { name, params: allowedValues(params, config.params), query: filteredQuery }
}

function sourcePath(value: unknown): string | null {
  const path = sanitizeReturnPath(value)
  if (!path) return null
  const target = new URL(path, 'https://lidradar.invalid')
  if (target.origin !== 'https://lidradar.invalid') return null
  const route =
    target.pathname === '/radar' ? 'radar' : target.pathname === '/analytics' ? 'analytics' : null
  if (!route) return /^\/risks\/[0-9a-f-]{36}$/i.test(target.pathname) ? target.pathname : null
  const query = new URLSearchParams(
    allowedValues(Object.fromEntries(target.searchParams), sources[route]?.query),
  )
  return query.size ? `${target.pathname}?${query}` : target.pathname
}

export const workspacesLocation = { name: 'workspaces' } as const

export function accountLocation(
  route: Pick<RouteLocationResolved, 'name' | 'params' | 'query'>,
  identity: Identity,
): RouteLocationRaw {
  return { name: 'account', state: { accountOrigin: { ...identity, source: sourceFrom(route) } } }
}

export function accountOriginLocation(
  router: Router,
  identity: Identity,
  available: (target: ReturnType<Router['resolve']>) => boolean,
): RouteLocationRaw {
  const origin = record(router.options.history.state.accountOrigin)
  if (
    !identity.userId ||
    origin.userId !== identity.userId ||
    origin.tenantId !== identity.tenantId
  )
    return workspacesLocation
  const source = sourceFrom(origin.source)
  if (!source || !router.hasRoute(source.name)) return workspacesLocation
  try {
    return available(router.resolve(source)) ? source : workspacesLocation
  } catch {
    return workspacesLocation
  }
}

export function accountComparisonLocation(router: Router, identity: Identity): RouteLocationRaw {
  return {
    name: 'settings-tariff',
    query: { from: 'account' },
    state: {
      accountComparison: identity,
      accountOrigin: router.options.history.state.accountOrigin ?? null,
    },
  }
}

export function hasAccountComparison(router: Router, identity: Identity): boolean {
  const comparison = record(router.options.history.state.accountComparison)
  return Boolean(
    identity.userId &&
    identity.tenantId &&
    comparison.userId === identity.userId &&
    comparison.tenantId === identity.tenantId,
  )
}

export function accountAfterComparison(router: Router): RouteLocationRaw {
  const state: HistoryState = {
    accountComparison: null,
    accountOrigin: router.options.history.state.accountOrigin ?? null,
  }
  return { name: 'account', state }
}
