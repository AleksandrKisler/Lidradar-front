<script setup lang="ts">
/**
 * Radar (Figma 21:1982 / 21:1753): заголовок с ручным обновлением, сводка и
 * активная лента с общими фильтрами. Контекст и дату рисует оболочка C (`RadarShell`).
 * Сводка и первая страница ленты запрашиваются параллельно; валюта и
 * часовой пояс берутся из организации выбранного рабочего пространства.
 * Фильтры по статусу с счётчиками из макета не выводятся: сводка не
 * содержит разбивки по статусам (см. docs/frontend-v2/STATUS.md).
 */
import { computed, nextTick, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useRealtimeState } from '@/shared/api'
import { UiGlyph, UiSpinner } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import {
  isOnboardingStepDone,
  useOnboardingQuery,
  useOrganizationQuery,
  useOnboardingTariff,
  tariffLabel,
} from '@/entities/organization'
import { useLocationsQuery } from '@/entities/location'
import {
  useRadarSummaryQuery,
  type RiskFeedStatus,
  type RiskFilters as Filters,
} from '@/entities/risk'
import { RadarSummary } from '@/widgets/radar-summary'
import { RiskFeed, RiskFilters } from '@/widgets/risk-feed'
import { OnboardingBanner } from '@/widgets/onboarding-progress'
import { parseRiskFeedStatus, parseRiskFilters, riskFiltersToQuery } from '../model/filters-query'

import { saveFeedPosition, readFeedPosition } from '../model/feed-position'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const tenantId = computed(() => session.tenantId)
const filters = computed<Filters>(() => parseRiskFilters(route.query))
/** Вкладка статуса фильтрует только ленту; сводка её не получает. */
const status = computed(() => parseRiskFeedStatus(route.query))

const organization = useOrganizationQuery(tenantId)
const locations = useLocationsQuery(tenantId)
const summary = useRadarSummaryQuery(tenantId, filters)

// Статус настройки читают только те, кто её ведёт: остальным подключение недоступно.
const onboarding = useOnboardingQuery(() =>
  session.can('location.manage') ? session.tenantId : null,
)
/** `true`, только когда сервер ответил и источник не подключён; пока неизвестно — `false`. */
const onboardingStatus = computed(() =>
  session.can('location.manage') && onboarding.isSuccess.value ? onboarding.data.value : undefined,
)
const sourceMissing = computed(() => {
  const data = onboardingStatus.value
  return Boolean(
    data &&
    data.facts.liveConnections === 0 &&
    data.steps.some((step) => step.key === 'CHANNEL') &&
    !isOnboardingStepDone(data, 'CHANNEL'),
  )
})
const resumeSourceSetup = computed(
  () =>
    session.can('integration.manage') &&
    sourceMissing.value &&
    onboarding.isFetchedAfterMount.value &&
    !onboarding.isFetching.value &&
    onboardingStatus.value?.nextStep === 'CHANNEL',
)
const { current: sourceTariff } = useOnboardingTariff(
  () => (resumeSourceSetup.value ? tenantId.value : null),
  { catalog: false },
)
const sourceQuota = computed(() => {
  const tariff = sourceTariff.data.value
  if (!sourceTariff.isSuccess.value || !tariff?.assignment || tariff.sourceLimit == null)
    return undefined
  return `На тарифе ${tariffLabel(tariff.assignment.tariffId)} занято ${tariff.sourceUsed} из ${tariff.sourceLimit} слотов.`
})

const currency = computed(() => organization.data.value?.defaultCurrency ?? null)
const timeZone = computed(() => organization.data.value?.defaultTimezone ?? 'UTC')

const feed = ref<InstanceType<typeof RiskFeed> | null>(null)
const realtime = useRealtimeState()
/** Автообновление недоступно: поток потерян или нет сети (красная точка у кнопки). */
const autoRefreshDown = computed(() => realtime.value === 'backoff' || realtime.value === 'offline')
const refreshing = computed(() => summary.isFetching.value || feed.value?.refreshing === true)
const loadedAt = computed(() => feed.value?.loadedAt ?? null)
onBeforeRouteLeave(() => {
  if (tenantId.value) saveFeedPosition(tenantId.value, route.fullPath, window.scrollY)
})
let restored = false
watch(loadedAt, async (value) => {
  if (!value || restored || !tenantId.value) return
  restored = true
  const top = readFeedPosition(tenantId.value, route.fullPath)
  if (top === undefined) return
  await nextTick()
  requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top })))
})

const locationNames = computed(() =>
  Object.fromEntries((locations.data.value ?? []).map((location) => [location.id, location.name])),
)

function setFilters(next: Filters): void {
  void router.replace({ query: riskFiltersToQuery(next, status.value) })
}

function setStatus(next: RiskFeedStatus | null): void {
  void router.replace({ query: riskFiltersToQuery(filters.value, next) })
}

function refresh(): void {
  void summary.refetch()
  if (session.can('location.manage')) void onboarding.refetch()
  feed.value?.refresh()
}
</script>

<template>
  <!-- Интервал между секциями: телефон 16 px (Figma 630:7214), планшет и desktop 24 px.
       С планшета заголовок и подзаголовок — две строки, обновление справа на обе (Figma 630:6182). -->
  <!-- Позицию возврата восстанавливает страница: browser anchoring не должен сдвигать её при смене оболочки. -->
  <div class="vnext flex flex-col gap-4 md:gap-5 lg:gap-6" style="overflow-anchor: none">
    <header
      class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 md:gap-y-1.5 lg:min-h-20"
    >
      <h1 class="text-[32px] leading-10 font-semibold text-ink md:text-[44px] md:leading-[55px]">
        Radar
      </h1>
      <div class="flex items-center gap-3 md:col-start-2 md:row-span-2 md:row-start-1">
        <p v-if="loadedAt" class="text-xs leading-[18px] text-muted" role="status">
          Обновлено в {{ loadedAt }}
        </p>
        <button
          type="button"
          class="relative flex size-[46px] shrink-0 items-center justify-center rounded-full border border-line bg-paper text-ink hover:bg-canvas"
          :aria-busy="refreshing || undefined"
          :aria-disabled="refreshing || undefined"
          :title="autoRefreshDown ? 'Автообновление недоступно: обновляйте вручную' : undefined"
          @click="!refreshing && refresh()"
        >
          <UiSpinner v-if="refreshing" class="size-5" />
          <UiGlyph v-else name="refresh" class="size-5" />
          <span
            v-if="autoRefreshDown"
            class="absolute top-[1px] right-[1px] size-3 rounded-full border-2 border-paper bg-danger"
            aria-hidden="true"
          />
          <!-- Состояние потока — в имени кнопки: текстовой плашки в макете нет (Figma 256:2511). -->
          <span class="sr-only"
            >Обновить Radar<template v-if="autoRefreshDown"
              >. Автообновление недоступно: обновляйте вручную</template
            ></span
          >
        </button>
      </div>
      <p class="col-span-2 text-[17px] leading-6 text-muted md:col-span-1 md:row-start-2">
        Риски в переписке, которым нужно ваше внимание
      </p>
    </header>

    <!-- Смена состояния потока озвучивается без плашки: её в макете нет (Figma 256:2511). -->
    <p v-if="autoRefreshDown" class="sr-only" role="status">
      Автообновление недоступно: обновляйте вручную
    </p>
    <OnboardingBanner v-if="tenantId && session.can('location.manage')" :tenant-id="tenantId" />
    <RadarSummary
      :summary="summary.data.value"
      :currency="currency"
      :loading="summary.isPending.value"
      :error="summary.error.value"
      @retry="summary.refetch()"
    />
    <RiskFeed
      v-if="tenantId"
      ref="feed"
      :tenant-id="tenantId"
      :filters="filters"
      :status="status"
      :time-zone="timeZone"
      :source-missing="sourceMissing"
      :resume-source-setup="resumeSourceSetup"
      :source-quota="sourceQuota"
      :can-connect-source="session.can('integration.manage')"
      :total="status ? undefined : summary.data.value?.openRisks"
      :location-names="locationNames"
    >
      <template #filters>
        <RiskFilters
          :model-value="filters"
          :status="status"
          :locations="locations.data.value ?? []"
          @update:status="setStatus"
          @update:model-value="setFilters"
        />
      </template>
    </RiskFeed>
  </div>
</template>

<style scoped>
.vnext {
  --color-muted: #556176;
}
</style>
