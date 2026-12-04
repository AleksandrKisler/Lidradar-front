export const operationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ImportIntent {
  operationId: string
  key: string
  planHash: string
  expiresAt: string
  replayed: boolean
  accepted: boolean
  waitUntil?: number
}

const prefix = (scope: string) => `lidradar.service-import.v1:${scope}:`

export function storeIntent(scope: string, intent: ImportIntent, latest = false) {
  sessionStorage.setItem(prefix(scope) + intent.operationId, JSON.stringify(intent))
  if (latest) sessionStorage.setItem(prefix(scope) + 'latest', intent.operationId)
}

export function readIntent(scope: string, operationId: string): ImportIntent | undefined {
  const raw = sessionStorage.getItem(prefix(scope) + operationId)
  if (!raw) return undefined
  const value = JSON.parse(raw) as Partial<ImportIntent>
  if (
    value.operationId !== operationId ||
    typeof value.key !== 'string' ||
    !operationIdPattern.test(value.key) ||
    typeof value.planHash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(value.planHash) ||
    typeof value.expiresAt !== 'string' ||
    typeof value.replayed !== 'boolean' ||
    typeof value.accepted !== 'boolean'
  )
    return undefined
  return value as ImportIntent
}

export function latestOperation(scope: string) {
  return sessionStorage.getItem(prefix(scope) + 'latest')
}

export function forgetIntent(scope: string, id: string) {
  sessionStorage.removeItem(prefix(scope) + id)
  if (latestOperation(scope) === id) sessionStorage.removeItem(prefix(scope) + 'latest')
}

export function waitForRead(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, Math.min(ms, 2_147_483_647))
    signal.addEventListener('abort', finish, { once: true })
    if (signal.aborted) finish()
  })
}
