// @vitest-environment jsdom
import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '@/shared/api'
import { useServiceImport } from '@/features/services/import-services'
import {
  confirmPreview,
  readOperation,
  uploadPrice,
} from '@/features/services/import-services/api/import-api'

vi.mock('@/features/services/import-services/api/import-api', () => ({
  confirmPreview: vi.fn(),
  readOperation: vi.fn(),
  readPreview: vi.fn(),
  uploadPrice: vi.fn(),
}))

const id = '01990000-0000-7000-8000-000000001001'
const hash = 'd'.repeat(64)
const plan: Awaited<ReturnType<typeof uploadPrice>> = {
  state: 'READY',
  previewId: id,
  planHash: hash,
  expiresAt: '2030-01-01T00:00:00Z',
  scope: 'ALL_LOCATIONS',
  source: {
    format: 'CSV',
    csv: { encoding: 'UTF_8', delimiter: 'SEMICOLON' },
    headerRow: 1,
    columns: { name: null, price: null, currency: null },
  },
  summary: { create: 1, update: 0, skipped: 0, error: 0 },
  rows: [],
  issues: [],
  localCopiesByName: {},
}
const unavailable = () =>
  new ApiError({ httpStatus: 503, code: 'UNAVAILABLE', retryAfterSeconds: 2 })
const missing = () => new ApiError({ httpStatus: 404, code: 'NOT_FOUND' })
const fixture = (linkedId?: string) => {
  const tenantId = ref('tenant-1')
  const scope = effectScope()
  const options = {
    context: () => ({ tenantId: tenantId.value, userId: 'user-1' }),
    linkedId: () => linkedId ?? null,
    refreshCatalog: vi.fn(),
    linkToResult: (operationId: string) => `/settings/services?importResult=${operationId}`,
  }
  const flow = scope.run(() => useServiceImport(options))!
  return { flow, scope, tenantId }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-02T00:00:00Z'))
  vi.resetAllMocks()
  sessionStorage.clear()
  vi.mocked(uploadPrice).mockImplementation(async () => structuredClone(plan))
})

afterEach(() => vi.useRealTimers())

it('waits before the first GET, replays only once, and preserves that limit after reload', async () => {
  const first = fixture()
  vi.mocked(confirmPreview).mockRejectedValue(unavailable())
  vi.mocked(readOperation)
    .mockRejectedValueOnce(
      new ApiError({ httpStatus: 429, code: 'RATE_LIMITED', retryAfterSeconds: 3 }),
    )
    .mockRejectedValue(missing())
  first.flow.open.value = true
  await first.flow.preview(new File(['a'], 'private.csv'))
  const confirming = first.flow.confirm()
  await vi.advanceTimersByTimeAsync(1999)
  expect(readOperation).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(readOperation).toHaveBeenCalledTimes(1)
  expect(confirmPreview).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(2999)
  expect(readOperation).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(readOperation).toHaveBeenCalledTimes(2)
  expect(confirmPreview).toHaveBeenCalledTimes(2)
  expect(vi.mocked(confirmPreview).mock.calls.map((call) => call.slice(0, 4))).toEqual([
    ['tenant-1', id, hash, expect.any(String)],
    ['tenant-1', id, hash, vi.mocked(confirmPreview).mock.calls[0]![3]],
  ])
  await vi.advanceTimersByTimeAsync(2000)
  await confirming
  expect(first.flow.presentation.value?.kind).toBe('connection-lost')
  first.scope.stop()

  const reloaded = fixture()
  reloaded.flow.open.value = true
  await vi.advanceTimersByTimeAsync(1)
  expect(readOperation).toHaveBeenCalledTimes(4)
  expect(confirmPreview).toHaveBeenCalledTimes(2)
  expect(Object.values(sessionStorage).join(' ')).not.toContain('private.csv')
  reloaded.scope.stop()
})

it('never replays a link and discards a late preview on tenant switch', async () => {
  vi.mocked(readOperation).mockRejectedValueOnce(missing())
  const linked = fixture(id)
  await vi.advanceTimersByTimeAsync(0)
  expect(readOperation).toHaveBeenCalledTimes(1)
  expect(confirmPreview).not.toHaveBeenCalled()
  expect(linked.flow.presentation.value?.kind).toBe('unavailable')
  linked.scope.stop()

  const active = fixture()
  active.flow.open.value = true
  let resolve!: (value: Awaited<ReturnType<typeof uploadPrice>>) => void
  vi.mocked(uploadPrice).mockReturnValueOnce(
    new Promise((complete) => {
      resolve = complete
    }),
  )
  const pending = active.flow.preview(new File(['a'], 'private.csv'))
  const signal = vi.mocked(uploadPrice).mock.calls[0]![3]
  active.tenantId.value = 'tenant-2'
  expect(signal.aborted).toBe(true)
  resolve(structuredClone(plan))
  await pending
  expect(active.flow.open.value).toBe(false)
  expect(active.flow.presentation.value).toBeUndefined()
  active.scope.stop()
})
