/** Чтение и запись собственной оценки в текущем контексте риска. */
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { isApiError } from '@/shared/api'
import { useSessionStore } from '@/entities/session'
import {
  invalidateRisk,
  ownRiskFeedbackKey,
  recordRiskFeedback,
  useOwnRiskFeedbackQuery,
  type RiskFeedback,
  type RiskFeedbackRequest,
  type RiskFeedbackScope,
} from '@/entities/risk'

function isAccessDenied(error: unknown): boolean {
  return isApiError(error) && (error.httpStatus === 401 || error.httpStatus === 403)
}

export function useRiskFeedback(
  tenantId: MaybeRefOrGetter<string>,
  riskId: MaybeRefOrGetter<string>,
) {
  const session = useSessionStore()
  const queryClient = useQueryClient()
  const scope = computed<RiskFeedbackScope | null>((previous) => {
    const tenant = toValue(tenantId)
    if (
      !session.user ||
      session.tenantId !== tenant ||
      !session.can('risks.read') ||
      !session.can('risks.manage')
    )
      return null
    const actorId = session.user.id
    const risk = toValue(riskId)
    if (previous?.actorId === actorId && previous.tenantId === tenant && previous.riskId === risk)
      return previous
    return { actorId, tenantId: tenant, riskId: risk }
  })
  const read = useOwnRiskFeedbackQuery(scope)
  const write = useMutation({
    mutationFn: ({ origin, body }: { origin: RiskFeedbackScope; body: RiskFeedbackRequest }) =>
      recordRiskFeedback(origin.tenantId, origin.riskId, body),
    onSuccess: async (_result, { origin }) => {
      const current = scope.value
      const sameAccount =
        current?.actorId === origin.actorId && current.tenantId === origin.tenantId
      const sameRisk = sameAccount && current.riskId === origin.riskId
      const refreshOwn = queryClient.invalidateQueries({
        queryKey: ownRiskFeedbackKey(origin),
        exact: true,
        refetchType: sameRisk ? 'active' : 'none',
      })
      const refreshRisk = sameAccount
        ? invalidateRisk(queryClient, origin.tenantId, origin.riskId, { feedback: true })
        : undefined
      await Promise.all([refreshOwn, refreshRisk])
    },
  })
  const accessError = computed(() => {
    const error = read.error.value
    if (isAccessDenied(error)) return error
    return isAccessDenied(write.error.value) ? write.error.value : null
  })
  const checking = computed(() => !!scope.value && read.isFetching.value)
  const assessment = computed(() =>
    scope.value &&
    read.isFetchedAfterMount.value &&
    !checking.value &&
    !read.isError.value &&
    !accessError.value
      ? (read.data.value?.feedback ?? null)
      : null,
  )

  /** Запись append-only, повторное нажатие блокируется состоянием pending. */
  function submit(body: RiskFeedbackRequest): Promise<RiskFeedback | null> {
    const origin = scope.value
    if (!origin || accessError.value || write.isPending.value) return Promise.resolve(null)
    return write.mutateAsync({ origin, body }).catch(() => null)
  }

  return {
    scope,
    assessment,
    checking,
    accessError,
    readError: read.error,
    refresh: read.refetch,
    submit,
    isPending: write.isPending,
    error: write.error,
    reset: write.reset,
  }
}
