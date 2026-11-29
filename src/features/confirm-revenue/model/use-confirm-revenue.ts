import { computed, onScopeDispose, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { is } from 'valibot'
import { ApiError, isApiError, isUnknownResult, type IdempotentStatus } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import { useSessionStore } from '@/entities/session'
import { invalidateRisk } from '@/entities/risk'
import {
  confirmRevenue,
  type ConfirmRevenueRequest,
  type ConfirmedRevenue,
} from '@/entities/revenue'
import {
  isStoppedReason,
  journalUnavailable,
  readPaymentEntry,
  writePaymentEntry,
  type PaymentAttempt,
  type PaymentEntry,
} from './payment-journal'
import { revenueCommandSchema } from './schema'

type Operation =
  { type: 'submit'; body: ConfirmRevenueRequest } | { type: 'retry' } | { type: 'reconcile' }

export function useConfirmRevenue(
  riskId: MaybeRefOrGetter<string>,
  opportunityId: MaybeRefOrGetter<string>,
) {
  const session = useSessionStore()
  const queryClient = useQueryClient()
  const context = computed(() => {
    const actor = session.user?.id
    const tenant = session.tenantId
    if (!actor || !tenant || !session.can('revenue.confirm')) return null
    const opportunity = toValue(opportunityId)
    return {
      scope: JSON.stringify([actor, tenant, 'revenue', opportunity]),
      tenant,
      opportunity,
      risk: toValue(riskId),
    }
  })

  const entry = shallowRef<PaymentEntry | null>(null)
  const status = shallowRef<IdempotentStatus>('idle')
  const error = shallowRef<unknown>(null)
  const result = shallowRef<ConfirmedRevenue | null>(null)
  const busy = shallowRef(false)
  const draft = computed(() => entry.value?.attempt ?? null)
  const canSend = computed(() => !!context.value && !!navigator.locks && !!entry.value)
  let generation = 0
  // After an unsuccessful durable settle, this instance may not offer a new send.
  const unavailableScopes = new Set<string>()

  function represent(value: PaymentEntry) {
    entry.value = value
    result.value = null
    const pending = value.attempt
    status.value = pending ? (pending.state === 'stopped' ? 'error' : 'unknown') : 'idle'
    error.value =
      pending?.state === 'stopped' ? new ApiError({ httpStatus: 409, code: pending.reason }) : null
  }

  function restore() {
    if (busy.value) return
    entry.value = null
    status.value = 'idle'
    error.value = null
    result.value = null
    const current = context.value
    if (!current) return
    try {
      represent(readPaymentEntry(current.scope))
    } catch (cause) {
      error.value = cause
      status.value = 'error'
      return
    }
    if (!navigator.locks || unavailableScopes.has(current.scope)) {
      error.value = journalUnavailable()
      status.value = 'error'
    }
  }

  watch(
    () => {
      const current = context.value
      return current && JSON.stringify([current.scope, current.risk])
    },
    () => {
      generation += 1
      busy.value = false
      restore()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    generation += 1
  })

  async function execute(operation: Operation): Promise<ConfirmedRevenue | true | null> {
    const current = context.value
    const expected = entry.value
    if (!current || !expected || busy.value || unavailableScopes.has(current.scope)) return null
    const version = generation
    const isCurrent = () => generation === version
    busy.value = true
    try {
      if (!navigator.locks) throw journalUnavailable()
      return await navigator.locks.request(current.scope, { ifAvailable: true }, async (lock) => {
        if (!isCurrent()) return null
        if (!lock) {
          status.value = 'error'
          error.value = new ApiError({ httpStatus: 409, code: 'PAYMENT_COMMAND_BUSY' })
          return null
        }
        const actual = readPaymentEntry(current.scope)
        if (actual.revision !== expected.revision) {
          represent(actual)
          if (!actual.attempt) {
            status.value = 'error'
            error.value = new ApiError({ httpStatus: 409, code: 'PAYMENT_COMMAND_CHANGED' })
          }
          return null
        }
        const previous = actual.attempt
        if (operation.type === 'reconcile') {
          if (previous?.state !== 'stopped') return null
          represent(writePaymentEntry(current.scope, null))
          return true
        }
        if (
          (operation.type === 'submit' && previous) ||
          (operation.type === 'retry' && (!previous || previous.state === 'stopped'))
        )
          return null
        const body = operation.type === 'submit' ? operation.body : previous?.body
        if (!is(revenueCommandSchema, body)) throw journalUnavailable()
        const attempt = { key: previous?.key ?? createUuid(), body, state: 'submitting' as const }

        const { scope } = current
        const reserved = writePaymentEntry(scope, attempt)
        entry.value = reserved
        status.value = 'pending'
        error.value = null

        // Only the reservation belonging to this HTTP request can be settled.
        function settle(next: PaymentAttempt | null): PaymentEntry {
          const stored = readPaymentEntry(scope)
          if (
            stored.revision !== reserved.revision ||
            stored.attempt?.key !== attempt.key ||
            stored.attempt.state !== 'submitting'
          )
            throw journalUnavailable()
          return writePaymentEntry(scope, next)
        }

        let response: ConfirmedRevenue
        try {
          response = await confirmRevenue(
            current.tenant,
            current.opportunity,
            attempt.key,
            attempt.body,
          )
        } catch (cause) {
          const code = isApiError(cause) ? cause.code : ''
          const stopped = isStoppedReason(code)
          const unknown =
            isUnknownResult(cause) ||
            (isApiError(cause) && [401, 403].includes(cause.httpStatus)) ||
            operation.type === 'retry'
          const next: PaymentAttempt | null = stopped
            ? { ...attempt, state: 'stopped', reason: code }
            : unknown
              ? { ...attempt, state: 'unknown' }
              : null
          const saved = settle(next)
          if (isCurrent()) {
            represent(saved)
            status.value = stopped || !unknown ? 'error' : 'unknown'
            error.value = cause
          }
          return null
        }
        const saved = settle(null)
        if (!isCurrent()) return null
        represent(saved)
        status.value = 'success'
        result.value = response
        void invalidateRisk(queryClient, current.tenant, current.risk, { revenue: true }).catch(
          () => undefined,
        )
        return response
      })
    } catch (cause) {
      // Do not release the original reservation if the journal cannot be read or saved.
      unavailableScopes.add(current.scope)
      if (isCurrent()) {
        status.value = 'error'
        error.value = cause instanceof ApiError ? cause : journalUnavailable()
      }
      return null
    } finally {
      if (isCurrent()) busy.value = false
    }
  }

  return {
    status,
    error,
    result,
    draft,
    isPending: computed(() => busy.value),
    canRetry: computed(
      () =>
        canSend.value &&
        (status.value === 'unknown' ||
          (status.value === 'error' &&
            isApiError(error.value) &&
            error.value.code === 'PAYMENT_COMMAND_BUSY' &&
            !!draft.value &&
            draft.value.state !== 'stopped')),
    ),
    commandBlocked: computed(
      () =>
        !canSend.value ||
        unavailableScopes.has(context.value?.scope ?? '') ||
        (isApiError(error.value) &&
          ['PAYMENT_COMMAND_CHANGED', 'PENDING_COMMAND_UNAVAILABLE'].includes(error.value.code)),
    ),
    submit: async (body: ConfirmRevenueRequest) => {
      const value = await execute({ type: 'submit', body })
      return value === true ? null : value
    },
    retry: async () => {
      const value = await execute({ type: 'retry' })
      return value === true ? null : value
    },
    reconcile: async () => (await execute({ type: 'reconcile' })) === true,
    reset: restore,
  }
}
