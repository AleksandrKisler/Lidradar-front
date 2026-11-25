<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { isApiError } from '@/shared/api'
import { parseInstant, useMediaQuery } from '@/shared/lib'
import { UiAlert, UiButton, UiCard, UiSkeleton } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import { consentState, useConsentQuery } from '@/entities/consent'
import { useMembersQuery } from '@/entities/team'
import { ConsentControls, ExportOrganizationCard } from '@/features/manage-consent'
import SettingsPageHead from './SettingsPageHead.vue'

const session = useSessionStore()
const wide = useMediaQuery('(min-width: 768px)')
const tenantId = computed(() => session.tenantId ?? '')
const organization = useOrganizationQuery(() => session.tenantId)
const timeZone = computed(() => organization.data.value?.defaultTimezone ?? 'UTC')
const consent = useConsentQuery(() => session.tenantId)
const members = useMembersQuery(() => (session.can('member.manage') ? session.tenantId : null))
const canManage = computed(() => session.can('organization.manage'))
const state = computed(() => (consent.data.value ? consentState(consent.data.value) : null))
const notice = ref<'grant' | 'revoke' | null>(null)
const alreadyActive = ref(false)
const consentTitle = ref<HTMLElement>()
const recoverConsentFocus = () =>
  document.querySelector<HTMLButtonElement>('#consent-refresh:not(:disabled)') ??
  consentTitle.value ??
  null
function showNotice(kind: 'grant' | 'revoke' | null, existing = false) {
  notice.value = kind
  alreadyActive.value = existing
}
watch(
  () => [session.tenantId, session.user?.id, canManage.value],
  () => {
    notice.value = null
  },
  { flush: 'sync' },
)
watch(consent.error, (error) => {
  if (isApiError(error) && error.isForbidden) void session.refresh().catch(() => {})
})
function personName(userId: string | undefined): string {
  if (!userId) return 'участник организации'
  if (userId === session.user?.id) return 'Вы'
  return (
    members.data.value?.find((item) => item.userId === userId)?.displayName ??
    'участник организации'
  )
}
function decisionTime(value: string) {
  const date = parseInstant(value)
  if (!date) return '—'
  const format = (zone: string) =>
    new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    })
      .format(date)
      .replace(' г.', '')
      .replace(' в ', ', ')
  try {
    return format(timeZone.value)
  } catch {
    return format('UTC')
  }
}
const documents = [
  ['terms', 'Пользовательское соглашение'],
  ['dpa', 'Поручение на обработку персональных данных'],
  ['privacy', 'Политика обработки персональных данных'],
  ['ai-data', 'Использование данных для улучшения AI'],
]
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 break-words md:gap-5">
    <SettingsPageHead title="Данные и конфиденциальность" />
    <UiAlert
      v-if="notice === 'grant'"
      tone="success"
      compact
      privacy-page
      :title="alreadyActive ? '✓ Согласие уже действовало' : '✓ Согласие выдано'"
    >
      {{
        alreadyActive
          ? 'Повторная выдача ничего не изменила.'
          : 'Новые переписки и вердикты могут включаться в наборы данных.'
      }}
    </UiAlert>
    <UiAlert
      v-else-if="notice === 'revoke'"
      tone="success"
      compact
      privacy-page
      title="✓ Согласие отозвано."
    />
    <div
      class="grid items-start gap-4 md:gap-5 lg:gap-4"
      :class="{ 'lg:grid-cols-2': session.can('organization.export') }"
    >
      <UiCard
        as="section"
        :padded="false"
        aria-labelledby="consent-title"
        class="flex flex-col gap-3.5 border-0! p-4 text-[0.9375rem] leading-[1.375rem] text-[#495b72] shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6 lg:text-ink lg:shadow-[0_4px_8px_rgba(60,88,125,0.05)]"
      >
        <h3
          id="consent-title"
          ref="consentTitle"
          tabindex="-1"
          class="text-xl leading-[1.625rem] font-semibold text-ink"
        >
          Обучение моделей
        </h3>
        <div
          class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3.5 md:gap-y-4 lg:gap-x-3 lg:gap-y-[3px] lg:py-[5px]"
        >
          <p class="text-base leading-[1.375rem] font-semibold text-ink">Согласие организации</p>
          <span
            class="inline-flex min-h-7 max-w-40 items-center justify-center font-semibold text-ink lg:row-span-2 lg:min-w-[78px]"
            :class="state === 'active' ? 'rounded-full bg-success-pale px-2.5 text-success!' : ''"
            data-testid="consent-status"
            >{{
              consent.isPending.value
                ? 'Загружаем…'
                : !state
                  ? 'Статус неизвестен'
                  : state === 'active'
                    ? '✓ Действует'
                    : 'Не дано'
            }}</span
          >
          <p v-if="consent.isPending.value" role="status" class="col-span-2 lg:col-span-1">
            Получаем состояние согласия…
          </p>
          <template v-else-if="consent.data.value">
            <div
              v-if="consent.data.value.consent"
              class="col-span-2 flex flex-col gap-1 text-xs leading-[18px] lg:col-span-1"
              data-testid="consent-audit"
            >
              <p>
                Выдано {{ decisionTime(consent.data.value.consent.grantedAt) }} ·
                {{ personName(consent.data.value.consent.grantedBy) }}
              </p>
              <p v-if="consent.data.value.consent.revokedAt">
                Отозвано {{ decisionTime(consent.data.value.consent.revokedAt) }} ·
                {{ personName(consent.data.value.consent.revokedBy) }}
              </p>
            </div>
            <p v-else class="col-span-2 lg:col-span-1">Согласие ещё не выдавалось.</p>
          </template>
        </div>
        <div v-if="consent.isPending.value" class="flex flex-col gap-2" aria-hidden="true">
          <UiSkeleton class="h-3 w-4/5 rounded-md! bg-[#f5f7fb]!" />
          <UiSkeleton class="h-3 w-3/5 rounded-md! bg-[#f5f7fb]!" />
        </div>
        <UiAlert
          v-if="consent.isError.value"
          :tone="consent.data.value ? 'warning' : 'danger'"
          compact
          privacy-page
          :title="consent.data.value ? '! Статус не обновлён' : '! Не удалось загрузить статус'"
          :trace-id="isApiError(consent.error.value) ? consent.error.value.traceId : ''"
        >
          {{
            consent.data.value
              ? 'Показаны последние загруженные данные. Перед изменением обновите статус.'
              : 'Решение о согласии неизвестно. Повторите загрузку.'
          }}
        </UiAlert>
        <UiButton
          v-if="consent.isError.value"
          id="consent-refresh"
          variant="secondary"
          class="w-full self-start md:w-auto"
          :loading="consent.isFetching.value"
          @click="consent.refetch()"
          >{{ consent.data.value ? 'Обновить статус' : 'Повторить загрузку' }}</UiButton
        >
        <p class="lg:text-[1rem]">
          Владелец может разрешить использовать переписки и вердикты команды для обучения и оценки
          моделей LidRadar.
        </p>
        <p v-if="state === 'active' || state === 'revoked'">
          Работа Radar не зависит от согласия. Отзыв прекращает новые включения в наборы данных и
          сохраняет историю решений.
        </p>
        <p v-else>Radar работает при любом решении. Согласие можно отозвать в любой момент.</p>
        <ConsentControls
          v-if="canManage && consent.data.value"
          v-show="!consent.isError.value"
          :tenant-id="tenantId"
          :desktop="wide"
          :status="consent.data.value"
          :blocked="consent.isError.value || consent.isFetching.value"
          :inline-notice="false"
          :fallback-focus="recoverConsentFocus"
          @notice="showNotice"
        />
        <p v-else-if="!canManage && consent.data.value" data-testid="consent-readonly">
          Изменить согласие может владелец организации.
        </p>
      </UiCard>
      <ExportOrganizationCard v-if="session.can('organization.export')" :tenant-id="tenantId" />
    </div>
    <UiCard
      as="section"
      :padded="false"
      aria-labelledby="legal-title"
      class="flex flex-col gap-3.5 border-0! p-4 shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6 lg:shadow-[0_4px_8px_rgba(60,88,125,0.05)]"
    >
      <h3 id="legal-title" class="text-xl leading-[1.625rem] font-semibold text-ink">Документы</h3>
      <ul class="flex flex-col gap-1 lg:gap-4">
        <li v-for="[path, label] in documents" :key="path">
          <a
            :href="`/legal/${path}.html`"
            target="_blank"
            rel="noopener"
            class="inline-flex min-h-11 max-w-full items-center text-[0.9375rem] leading-[1.375rem] font-semibold text-link hover:underline lg:min-h-10 lg:px-4"
            ><span>{{ label }}&nbsp;<span aria-hidden="true">↗</span></span></a
          >
        </li>
      </ul>
    </UiCard>
  </div>
</template>
