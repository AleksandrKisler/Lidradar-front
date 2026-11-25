<script setup lang="ts">
/**
 * Layout рабочего пространства. Проверяет право маршрута: без него вместо
 * страницы показывается нейтральное «Раздел недоступен» с тем же адресом,
 * чтобы прямой переход не раскрывал ничего лишнего. Смена организации
 * возвращает в Radar без фильтров — точки другой организации иные.
 */
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { hasAccountComparison, workspacesLocation } from '@/shared/lib'
import { UiAccessDenied } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { AppShell } from '@/widgets/app-shell'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const denied = computed(
  () => route.meta.permission !== undefined && !session.can(route.meta.permission),
)

const accountComparison = computed(
  () => route.name === 'settings-tariff' && route.query.from === 'account',
)
const comparisonAllowed = computed(
  () =>
    accountComparison.value &&
    session.isAuthenticated &&
    session.can('organization.manage') &&
    hasAccountComparison(router, { userId: session.user?.id ?? null, tenantId: session.tenantId }),
)
watch(
  [accountComparison, comparisonAllowed],
  ([isComparison, allowed]) => {
    if (isComparison && !allowed) void router.replace(workspacesLocation)
  },
  { immediate: true },
)

function onLoggedOut({ confirmed }: { confirmed: boolean }): void {
  void router.replace({ name: 'login', query: confirmed ? {} : { signout: 'unconfirmed' } })
}

function onWorkspaceSwitched(): void {
  void router.replace(accountComparison.value ? workspacesLocation : { name: 'radar' })
}
</script>

<template>
  <AppShell @logged-out="onLoggedOut" @workspace-switched="onWorkspaceSwitched">
    <div v-if="accountComparison && !comparisonAllowed" />
    <UiAccessDenied
      v-else-if="denied && !['settings-team', 'integrations'].includes(String(route.name))"
      back-label="Вернуться в Radar"
      @back="router.push({ name: 'radar' })"
    />
    <!-- These pages own a read-only denied view and gate their queries and actions. -->
    <RouterView v-else :key="route.name === 'settings-tariff' ? route.fullPath : 'shell-content'" />
  </AppShell>
</template>
