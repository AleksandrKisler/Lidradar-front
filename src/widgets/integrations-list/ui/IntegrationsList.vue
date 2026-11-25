<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useQueryClient, useQuery } from '@tanstack/vue-query'
import { UiButton, UiSkeleton, UiSpinner } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { fetchOrganizationTariff } from '@/entities/organization'
import { tenantScope } from '@/shared/api'
import { useLocationsQuery } from '@/entities/location'
import { integrationKeys, useConnectionsQuery } from '@/entities/integration'
import {
  ConnectChannelDialog,
  VKConnectionDialog,
  takeIntegrationDraft,
} from '@/features/connect-channel'
import IntegrationCard from './IntegrationCard.vue'
import IntegrationNotifications from './IntegrationNotifications.vue'
import maxDisabled from './assets/max-disabled.svg?no-inline'
import telegramLogo from './assets/telegram.svg?no-inline'
import vkLogo from './assets/vk.svg?no-inline'
import refreshIcon from './assets/refresh.svg?no-inline'
import errorIcon from './assets/error.svg?no-inline'
import manualIcon from './assets/refresh-manual.svg?no-inline'

const props = defineProps<{ tenantId: string; timeZone: string | null }>()
const session = useSessionStore()
const permitted = computed(
  () => session.tenantId === props.tenantId && session.can('integration.manage'),
)
const tenant = () => (permitted.value ? props.tenantId : null)
const connections = useConnectionsQuery(tenant, { pollVK: true })
const locations = useLocationsQuery(tenant)
const queryClient = useQueryClient()
const dialogOpen = ref(false)
const restoredDraft = ref(takeIntegrationDraft(session, props.tenantId))
const vkOpen = ref(false)
watch(
  vkOpen,
  (value) => {
    if (!value) restoredDraft.value = null
  },
  { flush: 'sync' },
)
const tariff = useQuery({
  queryKey: computed(() => [...tenantScope(props.tenantId), 'tariff']),
  queryFn: ({ signal }) => fetchOrganizationTariff(props.tenantId, signal),
  enabled: permitted,
  staleTime: 0,
})
const live = computed(() => items.value.filter((x) => x.status !== 'DISCONNECTED'))
const tariffName = computed(
  () =>
    (({ START: 'Start', GROWTH: 'Growth', PRO: 'Pro' }) as Record<string, string>)[
      tariff.data.value?.assignment?.tariffId ?? ''
    ] ??
    tariff.data.value?.assignment?.tariffId ??
    'Тариф',
)
const full = computed(
  () =>
    tariff.data.value?.sourceLimit != null &&
    tariff.data.value.sourceUsed >= tariff.data.value.sourceLimit,
)
const slotUsage = computed(
  () =>
    `${tariffName.value} · Занято ${tariff.data.value?.sourceUsed ?? '—'} из ${tariff.data.value?.sourceLimit ?? '—'}`,
)
const summary = computed(
  () =>
    `${slotUsage.value} · ${live.value.filter((x) => x.provider === 'CONNECTED_BUSINESS_BOT').length} Telegram и ${live.value.filter((x) => x.provider === 'VK_COMMUNITY').length} VK`,
)
onMounted(async () => {
  if (restoredDraft.value) {
    await Promise.allSettled([connections.refetch(), tariff.refetch()])
    vkOpen.value = true
  }
})
function openVK() {
  restoredDraft.value = takeIntegrationDraft(session, props.tenantId) ?? restoredDraft.value
  vkOpen.value = true
}
async function refreshUsage() {
  await tariff.refetch()
}
const refreshing = ref(false)
const hasData = computed(() => connections.data.value !== undefined)
const items = computed(() =>
  (connections.data.value ?? []).slice().sort((left, right) => {
    const rank = (status: string) => (status === 'DISCONNECTED' ? 1 : 0)
    return rank(left.status) - rank(right.status) || right.updatedAt.localeCompare(left.updatedAt)
  }),
)
const emptySources = computed(() => hasData.value && items.value.length === 0)
const locationName = (id: string | null) =>
  id ? (locations.data.value?.find((location) => location.id === id)?.name ?? 'Точка') : null
async function refresh() {
  if (!permitted.value || refreshing.value || connections.isFetching.value) return
  refreshing.value = true
  const scope = props.tenantId
  try {
    await Promise.allSettled([
      connections.refetch(),
      tariff.refetch(),
      queryClient.invalidateQueries({
        queryKey: integrationKeys.list(scope),
        predicate: (query) => query.queryKey.at(-1) === 'health',
      }),
    ])
  } finally {
    refreshing.value = false
  }
}
</script>

<template>
  <div class="integrations-page">
    <header class="integrations-heading">
      <div>
        <h1>Интеграции</h1>
        <p>Переписка клиентов и личные уведомления — два независимых подключения.</p>
      </div>
      <button
        type="button"
        class="integration-refresh"
        aria-label="Обновить источники"
        title="Обновить источники. Проверка связи запускается вручную"
        :aria-busy="refreshing || connections.isFetching.value || undefined"
        :disabled="!permitted || refreshing || connections.isFetching.value"
        @click="refresh"
      >
        <UiSpinner
          v-if="permitted && (refreshing || connections.isFetching.value)"
          class="size-5"
        /><img v-else :src="refreshIcon" width="20" height="20" alt="" />
        <img :src="manualIcon" width="12" height="12" alt="" class="refresh-manual" />
      </button>
    </header>
    <div
      v-if="permitted && connections.isError.value && hasData"
      class="integration-refresh-error"
      role="alert"
    >
      <div class="refresh-error-row">
        <UiButton variant="secondary" :loading="connections.isFetching.value" @click="refresh"
          >Повторить</UiButton
        >
        <p><img :src="errorIcon" width="20" height="20" alt="" />Не удалось обновить источники</p>
      </div>
      <p class="refresh-error-hint">
        Показаны ранее загруженные данные. Время снимка не изменилось.
      </p>
    </div>
    <section aria-labelledby="integrations-title" class="integrations-section">
      <div class="integrations-toolbar">
        <div>
          <h2 id="integrations-title">Источники сообщений</h2>
          <p v-if="permitted" class="source-summary">
            {{ emptySources ? `${slotUsage} общих слотов Telegram и VK` : summary }}
          </p>
        </div>
        <div v-if="permitted && !emptySources" class="connect-actions">
          <UiButton @click="dialogOpen = true">Подключить Telegram</UiButton>
          <UiButton variant="secondary" @click="openVK">Подключить VK</UiButton>
        </div>
      </div>
      <div class="integrations-layout">
        <div class="integrations-primary">
          <div v-if="!permitted" class="integration-empty integration-denied">
            <h3>Раздел недоступен</h3>
            <p>Источники сообщений подключает владелец организации.</p>
            <RouterLink :to="{ name: 'radar' }" class="integration-denied-back"
              >Вернуться в Radar</RouterLink
            >
          </div>
          <div
            v-else-if="connections.isPending.value"
            class="integration-skeleton"
            role="status"
            aria-label="Загрузка источников"
          >
            <div class="skeleton-header">
              <UiSkeleton class="sk skeleton-mark" />
              <div class="skeleton-name">
                <UiSkeleton class="sk skeleton-title" /><UiSkeleton class="sk skeleton-type" />
              </div>
              <UiSkeleton class="sk skeleton-badge skeleton-badge--desktop" />
            </div>
            <UiSkeleton class="sk skeleton-badge skeleton-badge--mobile" />
            <div class="skeleton-metadata">
              <div
                v-for="label in ['Последнее событие', 'Успешная операция', 'Последняя ошибка']"
                :key="label"
              >
                <p>{{ label }}</p>
                <UiSkeleton class="sk skeleton-value" />
              </div>
            </div>
            <hr />
            <div class="skeleton-actions">
              <UiSkeleton class="sk skeleton-action-main" /><UiSkeleton
                class="sk skeleton-action-secondary"
              /><UiSkeleton class="sk skeleton-action-tertiary" />
            </div>
            <UiSkeleton class="sk skeleton-read" />
          </div>
          <div
            v-else-if="connections.isError.value && !hasData"
            class="integration-first-error"
            role="alert"
          >
            <div class="flex items-start gap-3">
              <img :src="errorIcon" width="20" height="20" alt="" class="mt-0.5 shrink-0" />
              <div>
                <h3>Не удалось загрузить источники</h3>
                <p>Повторите попытку. Состояние подключений пока неизвестно.</p>
              </div>
            </div>
            <UiButton
              variant="secondary"
              :loading="connections.isFetching.value"
              @click="connections.refetch()"
              >Повторить</UiButton
            >
          </div>
          <template v-else>
            <ul v-if="emptySources" class="integrations-cards" aria-label="Выбор первого источника">
              <li class="source-choice-card">
                <div class="source-choice-heading">
                  <span class="source-choice-telegram">
                    <img :src="telegramLogo" width="24" height="24" alt="" />
                  </span>
                  <h3>Telegram</h3>
                </div>
                <p>Получайте сообщения клиентов через Telegram-бота.</p>
                <UiButton @click="dialogOpen = true">Подключить Telegram</UiButton>
              </li>
              <li class="source-choice-card">
                <div class="source-choice-heading">
                  <img :src="vkLogo" width="40" height="40" alt="" />
                  <h3>VK</h3>
                </div>
                <p>Получайте сообщения клиентов из чата с сообществом VK.</p>
                <UiButton @click="openVK">Подключить VK</UiButton>
              </li>
            </ul>
            <ul v-else class="integrations-cards" aria-label="Подключения">
              <IntegrationCard
                v-for="connection in items"
                :key="connection.id"
                :tenant-id="tenantId"
                :connection="connection"
                :location-name="locationName(connection.locationId)"
                :time-zone="timeZone"
                @changed="refreshUsage"
              />
            </ul>
          </template>
          <section v-if="permitted" class="integration-max" aria-label="MAX — интеграция в работе">
            <div class="max-heading">
              <span class="max-mark"><img :src="maxDisabled" width="22" height="22" alt="" /></span>
              <div class="max-name">
                <h3>MAX</h3>
                <p class="max-type">Источник переписки</p>
              </div>
              <span class="max-status">В работе</span>
            </div>
            <p>Интеграция с MAX в работе. Подключение переписки станет доступно позже.</p>
          </section>
        </div>
        <div class="integrations-bottom">
          <IntegrationNotifications :tenant-id="tenantId" :time-zone="timeZone" />
          <aside class="integration-help" aria-label="Справка об источниках">
            <h3>Как проверить получение сообщений</h3>
            <p>
              В Telegram отправьте сообщение в чат, доступный боту. В VK напишите сообществу и
              ответьте от его имени. Затем обновите источники.
            </p>
            <hr />
            <p>При отключении источника сохранённые диалоги и риски остаются доступны.</p>
          </aside>
        </div>
      </div>
    </section>
    <VKConnectionDialog
      v-if="permitted"
      v-model:open="vkOpen"
      :tenant-id="tenantId"
      :locations="locations.data.value ?? []"
      :summary="summary"
      :tariff-name="tariffName"
      :full="full"
      :reading="tariff.isFetching.value || locations.isPending.value || tariff.isError.value"
      :initial-draft="restoredDraft"
      @refresh="refreshUsage"
    />
    <ConnectChannelDialog
      v-if="permitted"
      v-model:open="dialogOpen"
      adaptive-instruction
      :tenant-id="tenantId"
      :locations="locations.data.value ?? []"
      :loading="locations.isPending.value"
      @connected="refreshUsage"
    />
  </div>
</template>

<style scoped>
.integrations-page {
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
}
.integrations-heading {
  display: flex;
  align-items: center;
  gap: 12px;
}
.integrations-heading > div {
  flex: 1;
  min-width: 0;
}
.integrations-heading h1 {
  font-size: 38px;
  line-height: 46px;
  font-weight: 600;
}
.integrations-heading p {
  margin-top: 4px;
  font-size: 15px;
  line-height: 22px;
  color: var(--color-secondary);
}
.integration-refresh {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 46px;
  height: 46px;
  border: 1px solid var(--color-line);
  border-radius: 50%;
  background: var(--color-paper);
}
.integration-refresh:disabled {
  opacity: 0.55;
}
.integration-refresh:hover:enabled {
  background: var(--color-action-pale);
}
.integrations-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.integrations-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
}
.integrations-toolbar h2 {
  font-size: 20px;
  line-height: 28px;
  font-weight: 600;
}
.integrations-toolbar button {
  width: 228px;
  flex-shrink: 0;
}
.integrations-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.integrations-primary,
.integrations-cards {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 16px;
}
.integration-max,
.integration-help,
.integration-empty,
.integration-first-error,
.integration-skeleton {
  padding: 24px;
  border: 1px solid var(--color-analytics-line);
  border-radius: var(--radius-card);
  min-width: 0;
}
.integration-max {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--color-muted);
}
.integration-max h3 {
  font-size: 17px;
  line-height: 24px;
  font-weight: 600;
}
.integration-max p {
  font-size: 14px;
  line-height: 20px;
}
.integration-max .max-type {
  margin-top: 2px;
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
}
.max-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--color-line);
}
.max-status {
  padding: 6px 12px;
  border-radius: 9999px;
  background: var(--color-line);
  font-size: 12px;
  line-height: 16px;
}
.integration-help {
  display: flex;
  flex-direction: column;
  gap: 16px;
  background: var(--color-paper);
}
.integration-help h3,
.integration-empty h3,
.integration-first-error h3 {
  font-size: 16px;
  line-height: 22px;
  font-weight: 600;
}
.integration-help p,
.integration-empty p,
.integration-first-error p {
  font-size: 14px;
  line-height: 20px;
  color: var(--color-secondary);
}
.integration-help hr,
.integration-skeleton hr {
  border: 0;
  height: 1px;
  background: var(--color-analytics-line);
}
.integration-empty,
.integration-first-error {
  display: flex;
  flex-direction: column;
  gap: 16px;
  background: var(--color-paper);
}
.integration-first-error h3 {
  color: var(--color-danger);
}
.integration-first-error p {
  margin-top: 4px;
}
.integration-first-error > button {
  width: 228px;
  max-width: 100%;
}
.integration-skeleton {
  display: flex;
  flex-direction: column;
  gap: 16px;
  background: var(--color-paper);
}
.skeleton-metadata,
.skeleton-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}
.skeleton-metadata p {
  font-size: 12px;
  line-height: 18px;
  color: var(--color-secondary);
}
.refresh-manual {
  position: absolute;
  left: 30px;
  top: 0;
}
@media (min-width: 1280px) {
  .integrations-layout {
    grid-template-columns: minmax(0, 760fr) minmax(0, 336fr);
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .integrations-heading h1 {
    font-size: 32px;
    line-height: 40px;
  }
}
@media (max-width: 767px) {
  .integrations-heading {
    position: relative;
    align-items: flex-start;
  }
  .integrations-heading h1 {
    font-size: 28px;
    line-height: 34px;
    padding-right: 58px;
  }
  .integrations-heading p {
    margin-top: 12px;
  }
  .integration-refresh {
    position: absolute;
    top: 0;
    right: 0;
  }
  .integrations-toolbar {
    flex-direction: column;
    align-items: stretch;
  }
  .integrations-toolbar button {
    width: 100%;
  }
  .integration-max,
  .integration-empty,
  .integration-first-error,
  .integration-skeleton {
    padding: 16px;
  }
  .integration-help {
    padding: 20px;
  }
  .skeleton-metadata {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
  }
  .skeleton-actions {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .skeleton-actions > :first-child {
    grid-column: 1/-1;
  }
}

.integration-refresh-error {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.refresh-error-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.refresh-error-row > button {
  width: 228px;
  flex-shrink: 0;
}
.refresh-error-row > p {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-danger);
  font-size: 14px;
  line-height: 20px;
}
.refresh-error-row img {
  flex-shrink: 0;
}
.refresh-error-hint {
  font-size: 12px;
  line-height: 18px;
  color: var(--color-secondary);
}
.integration-denied-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  max-width: 228px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-button);
  font-size: 17px;
  line-height: 20px;
  padding: 0 12px;
}
.skeleton-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.sk {
  background: var(--color-analytics-line);
  border-radius: 6px;
  flex-shrink: 0;
}
.skeleton-mark {
  width: 40px;
  height: 40px;
}
.skeleton-name {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.skeleton-title {
  width: 100%;
  height: 24px;
}
.skeleton-type {
  width: 220px;
  max-width: 100%;
  height: 18px;
}
.skeleton-badge {
  width: 88px;
  height: 20px;
}
.skeleton-value {
  margin-top: 4px;
  width: 100%;
  height: 22px;
}
.skeleton-actions {
  display: flex;
  gap: 8px;
}
.skeleton-action-main {
  width: 228px;
  height: 46px;
  max-width: 100%;
}
.skeleton-action-secondary {
  width: 148px;
  height: 46px;
  max-width: 100%;
}
.skeleton-read {
  width: 340px;
  max-width: 100%;
  height: 18px;
}
@media (max-width: 1023px) {
  .integrations-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 46px;
    gap: 24px 12px;
    align-items: center;
  }
  .integrations-heading > div {
    display: contents;
  }
  .integrations-heading h1 {
    grid-column: 1;
    grid-row: 1;
    padding: 0;
  }
  .integrations-heading p {
    grid-column: 1/-1;
    grid-row: 2;
    margin: 0;
  }
  .integration-refresh {
    grid-column: 2;
    grid-row: 1;
    position: relative;
    top: auto;
    right: auto;
  }
}
@media (max-width: 767px) {
  .integration-first-error > button {
    width: 100%;
  }
  .integration-help {
    padding: 16px;
  }
  .refresh-error-row {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }
  .refresh-error-row > button {
    width: 100%;
  }
  .skeleton-header {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr);
    gap: 8px 12px;
  }
  .skeleton-badge {
    grid-column: 2;
  }
  .skeleton-metadata {
    gap: 12px;
  }
  .skeleton-value {
    margin-top: 12px;
  }
  .skeleton-actions {
    flex-wrap: wrap;
  }
  .skeleton-action-main {
    width: 100%;
  }
  .skeleton-action-secondary {
    width: 158px;
  }
}

.skeleton-badge--mobile,
.skeleton-action-tertiary {
  display: none;
}
@media (max-width: 767px) {
  .skeleton-header {
    display: flex;
    gap: 12px;
  }
  .skeleton-name {
    gap: 8px;
  }
  .skeleton-type {
    width: 180px;
  }
  .skeleton-badge--desktop {
    display: none;
  }
  .skeleton-badge--mobile {
    display: block;
  }
  .skeleton-value {
    margin-top: 4px;
  }
  .skeleton-action-secondary,
  .skeleton-action-tertiary {
    display: block;
    width: calc((100% - 8px) / 2);
    height: 46px;
  }
  .skeleton-read {
    width: 100%;
    height: 36px;
  }
}
</style>

<style scoped>
.integrations-page {
  gap: 16px;
}
.integrations-heading h1 {
  font-size: 44px;
  line-height: 54px;
}
.integrations-heading p {
  font-size: 16px;
  line-height: 22px;
}
.integrations-toolbar h2 {
  font-size: 28px;
  line-height: 34px;
}
.source-summary {
  margin-top: 4px;
  font-size: 15px;
  line-height: 22px;
  color: var(--color-secondary);
}
.connect-actions {
  display: flex;
  gap: 12px;
  align-items: center;
}
.connect-actions :deep(button) {
  font-size: 15px;
  font-weight: 600;
  border-radius: 20px;
}
.connect-actions :deep(button:first-child) {
  width: 216px;
}
.connect-actions :deep(button:last-child) {
  width: 170px;
}
.integrations-layout {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.integrations-primary {
  width: 100%;
}
.integrations-cards,
.integrations-bottom {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
  width: 100%;
}
.integration-max,
.integration-help,
.source-choice-card {
  border: 0;
  border-radius: 24px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px rgb(60 88 125 / 5%);
}
.source-choice-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 24px;
}
.source-choice-heading {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.source-choice-heading > img,
.source-choice-telegram {
  flex-shrink: 0;
}
.source-choice-telegram {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border-radius: 50%;
  background: #0088cc;
}
.source-choice-heading h3 {
  font-size: 22px;
  line-height: 28px;
  font-weight: 600;
  color: var(--color-ink);
}
.source-choice-card p {
  font-size: 15px;
  line-height: 22px;
}
.source-choice-card :deep(.ui-button) {
  width: 216px;
  max-width: 100%;
  margin-top: auto;
  padding-inline: 12px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.integration-help {
  gap: 13px;
}
.integration-help h3,
.integration-max h3 {
  font-size: 22px;
  line-height: 28px;
}
.integration-help p {
  font-size: 15px;
  line-height: 22px;
}
.integration-help p:first-of-type {
  font-size: 16px;
}
.integration-max {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto;
  padding: 24px;
  gap: 3px 16px;
}
.max-heading,
.max-name {
  display: contents;
}
.integration-max .max-type {
  display: none;
}
.integration-max > p {
  grid-column: 2;
  margin: 0;
  font-size: 15px;
  line-height: 22px;
}
.max-status {
  grid-column: 3;
  grid-row: 1 / span 2;
  align-self: center;
  padding: 0;
  background: none;
  font-size: 15px;
  line-height: 22px;
  color: var(--color-ink);
  font-weight: 600;
}
.integration-max h3 {
  grid-column: 2;
  margin: 0;
}
.integration-max .max-mark {
  grid-column: 1;
  grid-row: 1 / span 2;
  align-self: center;
  background: var(--color-line);
}
@media (max-width: 1023px) {
  .source-choice-card :deep(.ui-button) {
    width: 100%;
  }
  .integration-max {
    display: flex;
    gap: 8px;
  }
  .max-heading {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .max-name {
    display: block;
    min-width: 0;
    flex: 1;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .source-summary {
    margin-top: 3px;
  }
  .integration-max,
  .integration-help,
  .source-choice-card {
    padding: 20px;
    gap: 14px;
  }
  .integration-max {
    gap: 8px;
  }
  .integrations-cards,
  .integrations-bottom {
    gap: 16px;
  }
  .integrations-heading {
    display: grid;
    grid-template-rows: 48px auto;
    row-gap: 4px;
  }
  .integrations-heading > div {
    display: contents;
  }
  .integrations-heading h1 {
    align-self: center;
    font-size: 36px;
    line-height: 44px;
  }
  .integrations-heading p {
    margin-top: 0;
  }
  .integration-refresh {
    align-self: start;
  }
  .integrations-toolbar {
    gap: 16px;
  }
  .integrations-toolbar > div:first-child {
    min-width: 0;
  }
  .connect-actions {
    gap: 12px;
  }
  .connect-actions :deep(button:first-child) {
    width: 216px;
  }
  .connect-actions :deep(button:last-child) {
    width: 154px;
  }
}
@media (max-width: 767px) {
  .integrations-page,
  .integrations-section,
  .integrations-layout,
  .integrations-primary {
    gap: 18px;
  }
  .source-summary {
    margin-top: 3px;
  }
  .integrations-cards,
  .integrations-bottom {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .source-choice-card {
    gap: 12px;
    padding: 16px;
  }
  .integrations-heading {
    grid-template-rows: 48px auto;
    gap: 4px 12px;
  }
  .integrations-heading h1 {
    align-self: center;
    font-size: 32px;
    line-height: 40px;
  }
  .integration-refresh {
    align-self: start;
  }
  .integrations-toolbar h2 {
    font-size: 28px;
    line-height: 34px;
  }
  .connect-actions {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .connect-actions :deep(button) {
    width: 100% !important;
  }
  .integration-max {
    padding: 16px;
    gap: 8px;
  }
  .integration-max h3 {
    margin: 0;
  }
  .integration-max > p {
    padding: 0;
    margin: 0;
  }
  .integration-help {
    padding: 16px;
    gap: 14px;
  }
  .integration-help h3 {
    font-size: 22px;
    line-height: 28px;
  }
}
</style>

<style scoped>
.source-summary,
.source-choice-card p,
.integrations-heading p,
.integration-help p,
.integration-max > p {
  color: #556176;
}
.integration-max h3 {
  color: var(--color-ink);
}
.connect-actions :deep(button:last-child) {
  border-color: #748298;
}
</style>
