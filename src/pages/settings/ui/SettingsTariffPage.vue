<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { accountAfterComparison, hasAccountComparison, workspacesLocation } from '@/shared/lib'
import { UiAlert, UiButton } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { TariffSelection } from '@/features/organization/select-tariff'
const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const tenantAtEntry = ref(session.tenantId)
const changed = ref(false)
watch(
  () => session.tenantId,
  () => {
    changed.value = true
  },
)
const target = computed(() =>
  route.query.from === 'account'
    ? 'account'
    : route.query.from === 'integrations'
      ? 'integrations'
      : route.query.from === 'team'
        ? 'settings-team'
        : route.query.from === 'locations'
          ? 'settings-company'
          : 'settings-company',
)
async function back() {
  if (changed.value || session.tenantId !== tenantAtEntry.value) {
    await router.push({ name: 'workspaces' })
    return
  }
  if (target.value === 'account') {
    const bound = hasAccountComparison(router, {
      userId: session.user?.id ?? null,
      tenantId: session.tenantId,
    })
    if (!bound || !session.can('organization.manage')) {
      await router.replace(workspacesLocation)
    } else if (router.options.history.state.back === '/account') {
      router.back()
    } else {
      await router.replace(accountAfterComparison(router))
    }
    return
  }
  const permitted =
    target.value === 'settings-team'
      ? session.can('member.manage')
      : target.value === 'integrations'
        ? session.can('integration.manage')
        : session.can('organization.manage')
  await router.push({ name: permitted ? target.value : 'radar' })
}
</script>
<template>
  <div class="mx-auto w-full max-w-[840px] pb-6">
    <UiAlert v-if="changed" tone="warning" title="Рабочее пространство изменилось"
      >Вернитесь к выбору компании.<UiButton variant="secondary" class="mt-3" @click="back"
        >Выбрать компанию</UiButton
      ></UiAlert
    >
    <TariffSelection
      v-else
      workspace
      :continue-label="
        target === 'account'
          ? 'Вернуться в аккаунт'
          : target === 'integrations'
            ? 'Вернуться к подключениям'
            : target === 'settings-team'
              ? 'Вернуться к команде'
              : 'Вернуться к точкам'
      "
      @cancel="back"
      @complete="back"
    />
  </div>
</template>
