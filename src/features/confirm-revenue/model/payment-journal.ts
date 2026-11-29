import * as v from 'valibot'
import { ApiError, pendingCommandStorageKey } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import { revenueCommandSchema } from './schema'

const stoppedReason = v.picklist([
  'IDEMPOTENCY_KEY_EXPIRED',
  'IDEMPOTENCY_CONFLICT',
  'RECOVERED_ALREADY_ATTRIBUTED',
])
export type StoppedReason = v.InferOutput<typeof stoppedReason>

const key = v.pipe(v.string(), v.uuid())
const payment = { key, body: revenueCommandSchema }
const attempt = v.variant('state', [
  v.object({ ...payment, state: v.picklist(['submitting', 'unknown']) }),
  v.object({ ...payment, state: v.literal('stopped'), reason: stoppedReason }),
])
export type PaymentAttempt = v.InferOutput<typeof attempt>

const journal = v.object({ revision: key, attempt: v.nullable(attempt) })
const legacy = v.object({
  ...payment,
  state: v.picklist(['submitting', 'unknown', 'conflict', 'expired']),
})
export type PaymentEntry = {
  revision: string | null
  attempt: PaymentAttempt | null
}

export function journalUnavailable(): ApiError {
  return new ApiError({ httpStatus: 0, code: 'PENDING_COMMAND_UNAVAILABLE' })
}

export function readPaymentEntry(scope: string): PaymentEntry {
  try {
    const raw = localStorage.getItem(pendingCommandStorageKey(scope))
    if (raw === null) return { revision: null, attempt: null }
    const entry: unknown = JSON.parse(raw)
    if (v.is(journal, entry)) return entry
    if (v.is(legacy, entry)) {
      const { key, body, state } = entry
      const reason =
        state === 'conflict'
          ? 'IDEMPOTENCY_CONFLICT'
          : state === 'expired'
            ? 'IDEMPOTENCY_KEY_EXPIRED'
            : null
      return {
        revision: key,
        attempt: reason ? { key, body, state: 'stopped', reason } : { key, body, state: 'unknown' },
      }
    }
  } catch {
    throw journalUnavailable()
  }
  throw journalUnavailable()
}

// An empty entry keeps the next revision without retaining payment details.
export function writePaymentEntry(scope: string, attempt: PaymentAttempt | null): PaymentEntry {
  const entry = { revision: createUuid(), attempt }
  try {
    localStorage.setItem(pendingCommandStorageKey(scope), JSON.stringify(entry))
  } catch {
    throw journalUnavailable()
  }
  return entry
}

export function isStoppedReason(value: string): value is StoppedReason {
  return v.is(stoppedReason, value)
}
