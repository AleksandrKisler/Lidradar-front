import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { apiClient, unwrap, type Schema } from '@/shared/api'

export type OwnRiskFeedback = Schema<'OwnRiskFeedback'>
export type RiskFeedbackScope = {
  actorId: string
  tenantId: string
  riskId: string
}

export function ownRiskFeedbackKey(scope: RiskFeedbackScope | null) {
  return ['own-risk-feedback', scope] as const
}

export function useOwnRiskFeedbackQuery(scope: MaybeRefOrGetter<RiskFeedbackScope | null>) {
  return useQuery({
    queryKey: computed(() => ownRiskFeedbackKey(toValue(scope))),
    enabled: computed(() => toValue(scope) !== null),
    placeholderData: () => undefined,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
    queryFn: ({ queryKey: [, requestScope], signal }) => {
      if (!requestScope) throw new Error('Risk feedback scope is required')
      return unwrap(
        apiClient.GET('/api/v1/risks/{riskId}/feedback', {
          params: {
            header: { 'X-Tenant-ID': requestScope.tenantId },
            path: { riskId: requestScope.riskId },
          },
          signal,
          cache: 'no-store',
        }),
      )
    },
  })
}
