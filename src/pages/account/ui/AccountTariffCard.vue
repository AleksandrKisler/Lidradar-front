<script setup lang="ts">
import { computed, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { isApiError } from '@/shared/api'
import { accountComparisonLocation, parseInstant } from '@/shared/lib'
import { UiAlert, UiButton, UiCard, UiGlyph } from '@/shared/ui'
import { tariffLabel, useOnboardingTariff } from '@/entities/organization'
import { useSessionStore } from '@/entities/session'

import arrow from './assets/arrow-dark.svg?no-inline'

const props = defineProps<{ tenantId: string; organizationName: string }>()
const session = useSessionStore()
const router = useRouter()
const { current } = useOnboardingTariff(() => props.tenantId, { catalog: false })
const assignment = computed(() => current.data.value?.assignment)
const freeAccess = computed(() => current.data.value?.freeAccess)
const freeAccessCopy = computed(() => {
  const free = freeAccess.value
  if (!free || free.status === 'UNKNOWN') {
    return 'Дата окончания бесплатного периода пока недоступна.'
  }
  if (free.status !== 'KNOWN') return null
  const date = parseInstant(free.endsAt)
  if (!date) return 'Дата окончания бесплатного периода пока недоступна.'
  try {
    const label = new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: free.timeZone,
    })
      .format(date)
      .replace(/\sг\./, '')
    return `Бесплатный период ${free.expired ? 'закончился' : 'закончится'} ${label}.`
  } catch {
    return 'Дата окончания бесплатного периода пока недоступна.'
  }
})
const forbidden = computed(() => {
  const error = current.error.value
  return isApiError(error) && error.isForbidden
})
watch(
  forbidden,
  (value) => {
    if (value) void session.refresh().catch(() => undefined)
  },
  { immediate: true },
)
const showAction = computed(
  () =>
    !current.isError.value &&
    !current.isFetching.value &&
    !!current.data.value &&
    session.membership?.tenantId === props.tenantId &&
    session.can('organization.manage'),
)
const comparison = computed(() =>
  accountComparisonLocation(router, {
    userId: session.user?.id ?? null,
    tenantId: props.tenantId,
  }),
)
</script>

<template>
  <UiCard
    v-if="forbidden"
    as="section"
    aria-label="Доступ к компании"
    :padded="false"
    class="flex flex-col items-end gap-3 p-4 md:p-6 lg:p-8"
  >
    <UiAlert class="w-full" privacy-page tone="warning" title="Доступ к компании изменился">
      Личные настройки доступны. Откройте рабочие пространства, чтобы выбрать доступную компанию.
    </UiAlert>
    <RouterLink :to="{ name: 'workspaces' }" class="account-link-button">
      Рабочие пространства
      <span class="grid size-5 shrink-0 place-items-center"><img :src="arrow" alt="" /></span>
    </RouterLink>
  </UiCard>
  <UiCard
    v-else
    as="section"
    aria-labelledby="account-company-name"
    :padded="false"
    class="account-tariff grid gap-3 p-4 md:p-6 lg:p-8"
  >
    <div class="flex flex-wrap items-center justify-between gap-4 md:border-0">
      <div class="min-w-0">
        <p class="text-[15px] leading-[22px] text-[#46546c]">Выбранная компания</p>
        <h2
          id="account-company-name"
          class="mt-1 text-[22px] leading-7 font-semibold wrap-anywhere"
        >
          {{ organizationName }}
        </h2>
      </div>
      <RouterLink v-if="showAction" :to="comparison" class="account-link-button max-md:hidden!">
        {{ assignment ? 'Сменить тариф' : 'Выбрать тариф' }}
        <span class="grid size-5 shrink-0 place-items-center"><img :src="arrow" alt="" /></span>
      </RouterLink>
    </div>
    <div class="h-px bg-line" aria-hidden="true" />
    <div
      v-if="current.isPending.value"
      role="status"
      class="flex items-center gap-2 p-4 font-medium"
    >
      <UiGlyph name="clock" class="size-5" /> Загружаем тариф…
    </div>
    <div v-else-if="current.isError.value" class="grid gap-3">
      <UiAlert privacy-page tone="danger" title="Не удалось загрузить тариф">
        Личные настройки доступны.
      </UiAlert>
      <UiButton
        class="account-button justify-self-end"
        variant="secondary"
        :loading="current.isFetching.value"
        @click="current.refetch()"
      >
        Повторить
      </UiButton>
    </div>
    <div v-else class="account-row items-center text-[15px] leading-[22px]">
      <div>
        <p class="text-[#46546c]">Текущий тариф</p>
        <p class="mt-1 font-semibold">
          {{ assignment ? tariffLabel(assignment.tariffId) : 'Тариф не выбран' }}
        </p>
      </div>
      <div class="grid gap-2">
        <p v-if="!assignment && !session.can('organization.manage')" class="text-account-muted">
          Тариф выбирает владелец компании.
        </p>
        <p v-else-if="!assignment && current.data.value?.required" class="text-account-muted">
          Выберите тариф, чтобы продолжить настройку компании.
        </p>
        <template v-if="freeAccess?.status === 'UNAVAILABLE'">
          <UiAlert privacy-page tone="danger" title="Не удалось загрузить дату окончания">
            Попробуйте ещё раз.
          </UiAlert>
          <UiButton
            class="account-button justify-self-end"
            variant="secondary"
            :loading="current.isFetching.value"
            @click="current.refetch()"
          >
            Повторить
          </UiButton>
        </template>
        <p v-else-if="freeAccessCopy" class="text-account-muted">{{ freeAccessCopy }}</p>
      </div>
    </div>
    <RouterLink
      v-if="showAction"
      :to="comparison"
      class="account-link-button justify-self-end md:hidden!"
    >
      {{ assignment ? 'Сменить тариф' : 'Выбрать тариф' }}
      <span class="grid size-5 shrink-0 place-items-center"><img :src="arrow" alt="" /></span>
    </RouterLink>
  </UiCard>
</template>
