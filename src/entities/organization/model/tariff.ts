import { computed, type MaybeRefOrGetter, toValue } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { tenantScope } from '@/shared/api'
import { fetchOrganizationTariff, fetchTariffCatalog } from '../api/organization-api'

export const onboardingTariffKeys = {
  catalog: (tenant: string) => [...tenantScope(tenant), 'tariff-catalog'] as const,
  current: (tenant: string) => [...tenantScope(tenant), 'tariff'] as const,
}
export function useOnboardingTariff(
  tenantId: MaybeRefOrGetter<string | null>,
  options: { catalog?: boolean } = {},
) {
  const current = useQuery({
    queryKey: computed(() => onboardingTariffKeys.current(toValue(tenantId) ?? '')),
    queryFn: ({ queryKey: [, tenant], signal }) => fetchOrganizationTariff(tenant, signal),
    enabled: computed(() => toValue(tenantId) !== null),
    staleTime: 0,
  })
  const catalog = useQuery({
    queryKey: computed(() => onboardingTariffKeys.catalog(toValue(tenantId) ?? '')),
    queryFn: ({ queryKey: [, tenant], signal }) => fetchTariffCatalog(tenant, signal),
    enabled: computed(() => options.catalog !== false && toValue(tenantId) !== null),
  })
  const canContinue = computed(
    () =>
      !current.isError.value &&
      Boolean(
        current.data.value &&
        (current.data.value.assignment || current.data.value.required === false),
      ),
  )
  return { current, catalog, canContinue }
}
export const tariffLabel = (id: string) =>
  ({ START: 'Start', GROWTH: 'Growth', PRO: 'Pro' })[id] ?? id
