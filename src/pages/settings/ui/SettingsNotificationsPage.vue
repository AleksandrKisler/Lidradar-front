<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { UiAlert, UiButton, UiSkeleton } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import { RISK_TYPES, riskTypeLabel } from '@/entities/risk'
import {
  severityThresholdLabel,
  notificationTimeZoneLabel,
  usePreferencesQuery,
  useTelegramLinkQuery,
  type NotificationPreference,
} from '@/entities/notification'
import { TelegramSettingsCard } from '@/features/link-telegram'
import { PreferenceDialog } from '@/features/edit-notification-preference'
import SettingsPageHead from './SettingsPageHead.vue'
const session = useSessionStore()
const tenantId = computed(() => session.tenantId ?? '')
const scope = computed(() => `${tenantId.value}/${session.user?.id ?? ''}`)
const organization = useOrganizationQuery(() => session.tenantId)
const organizationName = computed(
  () => organization.data.value?.name ?? session.membership?.organizationName,
)
const subtitle = computed(
  () =>
    `Эти правила действуют для вашего аккаунта в ${organizationName.value ? `организации ${organizationName.value}` : 'рабочем пространстве'}.`,
)
const timeZone = computed(() => organization.data.value?.defaultTimezone ?? '')
const scheduleNote = computed(() => {
  const zone = timeZone.value
  if (!zone) return 'Часовой пояс пока недоступен.'
  const label = notificationTimeZoneLabel(zone)
  return zone === 'Europe/Moscow'
    ? `Время московское${label.slice(zone.length)}.`
    : `Время указано по часовому поясу ${label}.`
})
const link = useTelegramLinkQuery(() => session.tenantId)
const preferences = usePreferencesQuery(() => session.tenantId)
const rows = computed(() =>
  RISK_TYPES.flatMap(
    (riskType) => preferences.data.value?.find((row) => row.riskType === riskType) ?? [],
  ),
)
const telegramSelected = computed(() =>
  rows.value.some((row) => row.telegramEnabled && row.deliveryMode !== 'DISABLED'),
)
const selected = ref<NotificationPreference | null>(null)
const open = ref(false)
const origin = (row: NotificationPreference) => (row.isDefault ? 'По умолчанию' : 'Настроено вами')
function channels(row: NotificationPreference) {
  if (row.inAppEnabled && row.telegramEnabled) return 'LidRadar и Telegram'
  if (row.inAppEnabled) return 'Внутри LidRadar'
  if (row.telegramEnabled) return 'Личный Telegram'
  return 'Каналы выключены'
}
function edit(row: NotificationPreference, event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
  selected.value = row
  open.value = true
}
watch(
  scope,
  () => {
    open.value = false
    selected.value = null
  },
  { flush: 'sync' },
)
</script>
<template>
  <div class="flex min-w-0 flex-col gap-4 md:gap-5">
    <SettingsPageHead title="Уведомления" :subtitle="subtitle" />
    <TelegramSettingsCard
      v-if="tenantId"
      :key="scope"
      :tenant-id="tenantId"
      :time-zone="timeZone || 'UTC'"
      :telegram-selected="telegramSelected"
    />
    <section
      class="flex min-w-0 flex-col gap-3.5 rounded-card bg-paper p-4 shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6"
      aria-labelledby="preferences-title"
    >
      <div class="flex flex-col gap-3.5 md:gap-4 lg:gap-[5px]">
        <h3 id="preferences-title" class="text-xl leading-[26px] font-semibold text-ink">
          {{
            preferences.isPending.value
              ? 'Загружаем правила...'
              : !preferences.data.value
                ? 'Не удалось загрузить правила'
                : 'О каких рисках уведомлять'
          }}
        </h3>
        <p class="text-[15px] leading-[22px] text-[#495b72] lg:text-ink">
          <template v-if="preferences.isPending.value"
            >Подождите, получаем ваши настройки.</template
          >
          <template v-else-if="!preferences.data.value"
            >Проверьте соединение и повторите попытку.</template
          >
          <template v-else>Каждое правило сохраняется отдельно. {{ scheduleNote }}</template>
        </p>
      </div>
      <div v-if="preferences.isPending.value" role="status" aria-label="Загрузка настроек">
        <div
          v-for="n in 6"
          :key="n"
          class="flex flex-col gap-2 px-4 py-4"
          :style="{ height: n === 6 ? '70px' : '86px' }"
        >
          <UiSkeleton
            class="rounded-md bg-line"
            style="height: 18px; width: 56.6%; background-color: var(--color-line)"
          />
          <UiSkeleton
            class="h-3 rounded-md bg-line"
            style="width: 77.2%; background-color: var(--color-line)"
          />
        </div>
      </div>
      <UiButton
        v-else-if="!preferences.data.value"
        variant="secondary"
        class="w-full"
        @click="preferences.refetch()"
        >Повторить загрузку</UiButton
      >
      <template v-else>
        <template v-if="preferences.isError.value">
          <UiAlert compact tone="danger" title="Правила не обновлены"
            >Показаны последние загруженные настройки. Повторите обновление.</UiAlert
          >
          <UiButton
            variant="secondary"
            class="w-full md:w-auto md:self-start"
            @click="preferences.refetch()"
            >Повторить обновление</UiButton
          >
        </template>
        <UiAlert
          v-if="rows.length !== RISK_TYPES.length"
          tone="warning"
          title="Получены не все правила"
          >Обновите список, чтобы прочитать недостающие настройки.<UiButton
            variant="ghost"
            @click="preferences.refetch()"
            >Обновить список</UiButton
          ></UiAlert
        >
        <table
          class="notification-rules text-left text-[15px] leading-[22px] text-ink"
          role="table"
          aria-label="Настройки по типам рисков"
        >
          <thead class="max-lg:sr-only" role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">Тип риска</th>
              <th scope="col" role="columnheader">Режим и важность</th>
              <th scope="col" role="columnheader">Каналы</th>
              <th scope="col" role="columnheader">Правило</th>
              <th scope="col" role="columnheader">Действие</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="row in rows" :key="row.riskType" role="row">
              <th scope="row" role="rowheader" class="rule-risk">
                <h4 class="text-base font-semibold lg:text-[15px]">
                  {{ riskTypeLabel(row.riskType) }}
                </h4>
                <p class="mt-0.5 font-normal text-[#495b72] lg:hidden">{{ origin(row) }}</p>
              </th>
              <td
                class="rule-mode"
                :class="{ 'rule-mode-disabled': row.deliveryMode === 'DISABLED' }"
                role="cell"
              >
                <template v-if="row.deliveryMode === 'DISABLED'">Не уведомлять</template>
                <template v-else>
                  <span>{{
                    row.deliveryMode === 'DIGEST' ? `Сводка в ${row.digestTime}` : 'Сразу'
                  }}</span
                  ><span class="lg:hidden"> · </span
                  ><span class="lg:block">{{ severityThresholdLabel(row.minimumSeverity) }}</span>
                  <template v-if="row.quietHoursEnabled">
                    <span class="lg:hidden"> · </span
                    ><span class="lg:block"
                      >Тихие часы {{ row.quietHoursStart }}–{{ row.quietHoursEnd }}</span
                    >
                  </template>
                </template>
              </td>
              <td
                class="rule-channel text-[#495b72] lg:text-ink"
                :class="{ 'hidden lg:table-cell': row.deliveryMode === 'DISABLED' }"
                role="cell"
              >
                {{ row.deliveryMode === 'DISABLED' ? '—' : channels(row) }}
              </td>
              <td class="hidden lg:table-cell" role="cell">{{ origin(row) }}</td>
              <td class="rule-action" role="cell">
                <UiButton
                  variant="plain"
                  class="h-11! justify-start! px-4! text-link! hover:bg-action-pale lg:h-10!"
                  :aria-label="`Изменить: ${riskTypeLabel(row.riskType)}`"
                  @click="edit(row, $event)"
                >
                  Изменить
                </UiButton>
              </td>
            </tr>
          </tbody>
        </table>
      </template>
    </section>
    <PreferenceDialog
      v-if="selected"
      :key="`${scope}/${selected.riskType}`"
      v-model:open="open"
      :tenant-id="tenantId"
      :preference="selected"
      :telegram-linked="link.data.value?.linked ?? false"
      :time-zone="timeZone || 'UTC'"
      @saved="selected = $event"
    />
  </div>
</template>

<style scoped>
.notification-rules {
  width: 100%;
  overflow-wrap: anywhere;
}

.notification-rules tbody > tr + tr {
  border-top: 1px solid var(--color-line);
}

@media (width < 64rem) {
  .notification-rules,
  .notification-rules tbody {
    display: block;
  }

  .notification-rules tbody tr {
    display: grid;
    padding-block: 6px;
  }

  .notification-rules tbody > tr:not(:first-child) {
    margin-top: 6px;
    padding-top: 12px;
  }
}

@media (width < 48rem) {
  .rule-risk,
  .rule-action {
    justify-self: start;
  }

  .rule-mode,
  .rule-action {
    margin-top: 6px;
  }

  .rule-channel {
    margin-top: 2px;
  }
}

@media (48rem <= width < 64rem) {
  .notification-rules tbody tr {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 112px;
    align-content: center;
    align-items: center;
    column-gap: 14px;
    min-height: 60px;
    padding-block: 0;
  }

  .notification-rules tbody > tr:not(:first-child) {
    min-height: 67px;
    padding-top: 6px;
  }

  .rule-risk,
  .rule-action {
    grid-row: 1 / span 2;
  }

  .rule-mode {
    grid-area: 1 / 2;
    align-self: end;
  }

  .rule-mode-disabled {
    grid-row: 1 / span 2;
    align-self: center;
  }

  .rule-channel {
    grid-area: 2 / 2;
    align-self: start;
    margin-top: 2px;
  }

  .rule-action {
    grid-column: 3;
  }
}

@media (width >= 64rem) {
  .notification-rules {
    table-layout: fixed;
  }

  .notification-rules :is(th, td) {
    padding: 7px 10px;
  }

  .notification-rules thead th {
    background: var(--color-action-pale);
    padding-block: 8px;
    font-weight: 600;
  }

  .notification-rules thead th:first-child {
    width: 26%;
    border-radius: 8px 0 0 8px;
  }

  .notification-rules thead th:nth-child(2) {
    width: 25%;
  }

  .notification-rules thead th:nth-child(3) {
    width: 24%;
  }

  .notification-rules thead th:last-child {
    width: 107px;
    border-radius: 0 8px 8px 0;
  }
}
</style>
