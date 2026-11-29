<script setup lang="ts">
/**
 * Radar (Figma 21:1982 / 21:1753): заголовок с ручным обновлением, сводка и
 * активная лента с общими фильтрами. Контекст и дату рисует оболочка C (`RadarShell`).
 * Сводка и первая страница ленты запрашиваются параллельно; валюта и
 * часовой пояс берутся из организации выбранного рабочего пространства.
 * Фильтры по статусу с счётчиками из макета не выводятся: сводка не
 * содержит разбивки по статусам (см. docs/frontend-v2/STATUS.md).
 */
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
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
  riskKeys,
  useRadarSummaryQuery,
  type RiskFeedStatus,
  type RiskFilters as Filters,
} from '@/entities/risk'
import { RadarSummary } from '@/widgets/radar-summary'
import { RiskFeed, RiskFilters } from '@/widgets/risk-feed'
import { OnboardingBanner } from '@/widgets/onboarding-progress'
import { parseRiskFeedStatus, parseRiskFilters, riskFiltersToQuery } from '../model/filters-query'

import {
  findFeedAnchor,
  saveFeedPosition,
  takeFeedPosition,
  type FeedPosition,
} from '../model/feed-position'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()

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
const radar = ref<HTMLElement | null>(null)
const feedContext = computed(() =>
  session.user && tenantId.value
    ? JSON.stringify([
        session.user.id,
        tenantId.value,
        riskFiltersToQuery(filters.value, status.value),
      ])
    : null,
)

function cardElements(): HTMLElement[] {
  return [...(radar.value?.querySelectorAll<HTMLElement>('[data-risk-id]') ?? [])]
}

function capturePosition(riskId?: string): FeedPosition | undefined {
  const cards = cardElements()
  const visible = (card: HTMLElement) => {
    const rect = card.getBoundingClientRect()
    return rect.bottom > 0 && rect.top < window.innerHeight
  }
  const card =
    cards.find((item) => item.dataset.riskId === riskId) ?? cards.find(visible) ?? cards[0]
  if (!card?.dataset.riskId) return undefined
  return {
    anchorId: card.dataset.riskId,
    anchorTop: card.getBoundingClientRect().top,
    scrollTop: window.scrollY,
    orderedIds: cards.flatMap((element) => element.dataset.riskId ?? []),
    pageCount: feed.value?.loadedPages ?? 0,
  }
}

function restorePosition(position: FeedPosition) {
  const cards = new Map(
    cardElements().flatMap((card) =>
      card.dataset.riskId ? [[card.dataset.riskId, card] as const] : [],
    ),
  )
  const anchor = findFeedAnchor(position, new Set(cards.keys()))
  if (anchor) {
    const top = cards.get(anchor)!.getBoundingClientRect().top
    window.scrollTo({ top: window.scrollY + top - position.anchorTop, behavior: 'instant' })
  } else if (cards.size) {
    window.scrollTo({ top: position.scrollTop, behavior: 'instant' })
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
}

let active = true
let restoring = false
let layoutRevision = 0
let refreshPosition: FeedPosition | undefined
let awaitingReturn = true
onScopeDispose(() => {
  active = false
})

onBeforeRouteLeave((to) => {
  const context = feedContext.value
  if (to.name !== 'risk' || !context) return
  const riskId = typeof to.params.riskId === 'string' ? to.params.riskId : undefined
  const position = capturePosition(riskId)
  if (position) saveFeedPosition(context, position)
})

async function afterLayout(): Promise<void> {
  await nextTick()
  await document.fonts?.ready
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
}

watch(
  [feedContext, () => feed.value?.loadedPages, refreshing, () => organization.isPending.value],
  async ([context, pages, isRefreshing, loadingOrganization]) => {
    if (!awaitingReturn || !context || !pages || isRefreshing || loadingOrganization) return
    awaitingReturn = false
    const position = takeFeedPosition(context)
    if (!position) return
    restoring = true
    try {
      await feed.value?.refreshOnReturn()
      while (
        active &&
        context === feedContext.value &&
        feed.value?.canRestorePages &&
        feed.value.loadedPages < position.pageCount
      ) {
        if (!(await feed.value.restoreNextPage())) break
      }
      await afterLayout()
      if (active && context === feedContext.value) restorePosition(position)
    } finally {
      restoring = false
    }
  },
  { immediate: true },
)

// При обновлении данные уже новые, а DOM ещё показывает предыдущий снимок.
watch(
  [
    () => feed.value?.cards,
    () => feed.value?.refreshError,
    () => summary.data.value,
    () => summary.error.value,
  ],
  async () => {
    const context = feedContext.value
    if (awaitingReturn || restoring || !context || window.scrollY === 0) return
    refreshPosition ??= capturePosition()
    const position = refreshPosition
    if (!position) return
    const revision = ++layoutRevision
    await afterLayout()
    if (active && context === feedContext.value && revision === layoutRevision) {
      refreshPosition = undefined
      restorePosition(position)
    }
  },
)

watch(feedContext, (context, previous) => {
  if (!context || !previous || context === previous) return
  awaitingReturn = false
  layoutRevision++
  refreshPosition = undefined
  takeFeedPosition(context)
  if (tenantId.value) {
    void queryClient.resetQueries({
      queryKey: riskKeys.activeFeed(tenantId.value, filters.value, status.value),
      exact: true,
    })
  }
  void nextTick(() => {
    if (active && context === feedContext.value) window.scrollTo({ top: 0, behavior: 'instant' })
  })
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
  <div
    ref="radar"
    class="vnext flex flex-col gap-4 md:gap-5 lg:gap-6"
    style="overflow-anchor: none"
  >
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
