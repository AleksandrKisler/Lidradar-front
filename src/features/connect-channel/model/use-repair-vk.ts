import { computed, onScopeDispose, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { isApiError, isUnknownResult } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import { useSessionStore } from '@/entities/session'
import { integrationKeys, repairVKConnection, type ChannelConnection } from '@/entities/integration'
import { organizationKeys } from '@/entities/organization'
export function useRepairVK(tenantId: () => string, connection: () => ChannelConnection) {
  const session = useSessionStore(),
    client = useQueryClient()
  const busy = ref(false),
    error = ref('')
  let epoch = 0,
    intent: { id: string; generation: number; key: string } | null = null
  const context = computed(() =>
    JSON.stringify([
      tenantId(),
      connection().id,
      session.tenantId,
      session.user?.id,
      session.role,
      session.isAuthenticated,
      session.can('integration.manage'),
    ]),
  )
  function reset() {
    epoch++
    busy.value = false
    error.value = ''
    intent = null
  }
  watch(context, reset, { flush: 'sync' })
  onScopeDispose(reset)
  async function run() {
    const item = connection(),
      tenant = tenantId()
    if (
      busy.value ||
      !session.isAuthenticated ||
      session.tenantId !== tenant ||
      !session.can('integration.manage') ||
      item.provider !== 'VK_COMMUNITY' ||
      !item.vk ||
      item.status === 'DISCONNECTED'
    )
      return
    const run = epoch
    intent ??= { id: item.id, generation: item.vk.generation, key: createUuid() }
    busy.value = true
    error.value = ''
    try {
      await repairVKConnection(tenant, intent.id, {
        clientRequestId: intent.key,
        expectedGeneration: intent.generation,
      })
      if (run === epoch) intent = null
    } catch (cause) {
      if (run !== epoch) return
      error.value = isUnknownResult(cause)
        ? 'Результат восстановления неизвестен. Перечитываем состояние подключения.'
        : 'Не удалось восстановить связь. Проверьте настройки VK и повторите попытку.'
      if (
        !isUnknownResult(cause) &&
        !(
          isApiError(cause) &&
          ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'].includes(cause.code)
        )
      )
        intent = null
    } finally {
      await Promise.allSettled([
        client.invalidateQueries({ queryKey: integrationKeys.list(tenant) }),
        client.invalidateQueries({ queryKey: organizationKeys.onboarding(tenant) }),
        client.invalidateQueries({ queryKey: ['tenant', tenant, 'tariff'] }),
      ])
      if (run === epoch) busy.value = false
    }
  }
  return { busy, error, run }
}
