<script setup lang="ts">
/**
 * Активная лента Radar с курсорной подгрузкой.
 *
 * Порядок карточек — серверный приоритет, страницы не пересортировываются.
 * Ошибка при обновлении не стирает последний успешный снимок: список
 * остаётся, а предупреждение указывает время последней удачной загрузки.
 * Пустое состояние показывается только после успешного пустого ответа.
 * Если известно, что источник сообщений не подключён, пустая лента говорит об
 * этом и ведёт к подключению: фраза «всё под контролем» при отсутствии
 * переписки была бы ложным успокоением.
 */
import { computed, onScopeDispose, ref, toRef } from 'vue'
import { RouterLink } from 'vue-router'
import { formatTime } from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiCard,
  UiEmptyState,
  UiErrorState,
  UiIcon,
  UiSkeleton,
} from '@/shared/ui'
import {
  toRiskCard,
  useActiveRisksQuery,
  type RiskFeedStatus,
  type RiskFilters,
} from '@/entities/risk'
import RiskCard from './RiskCard.vue'
import disconnectedSource from './assets/source-disconnected.svg?no-inline'

const props = defineProps<{
  tenantId: string
  filters: RiskFilters
  /** Вкладка статуса; без неё — все активные риски. */
  status?: RiskFeedStatus | null | undefined
  timeZone: string
  /** Известно, что ни один источник сообщений не подключён. */
  sourceMissing?: boolean | undefined
  /** Незавершённый шаг CHANNEL подтверждён свежим ответом для этого Radar. */
  resumeSourceSetup?: boolean | undefined
  sourceQuota?: string | undefined
  /** У пользователя есть право подключать источники. */
  canConnectSource?: boolean | undefined
  /** Имена точек по идентификатору для подписи карточки. */
  locationNames?: Record<string, string> | undefined
}>()

const query = useActiveRisksQuery(
  toRef(props, 'tenantId'),
  toRef(props, 'filters'),
  toRef(props, 'status'),
)

const cards = computed(() =>
  (query.data.value?.pages ?? []).flatMap((page) => page.items.map(toRiskCard)),
)
const loadedAt = computed(() =>
  query.dataUpdatedAt.value
    ? formatTime(new Date(query.dataUpdatedAt.value), props.timeZone)
    : null,
)

/** Представление ленты: плитки или список (Figma 21:1982 / 21:1753). */
const VIEW_KEY = 'lidradar.radar.view'
function readView(): 'tiles' | 'list' {
  try {
    return localStorage.getItem(VIEW_KEY) === 'tiles' ? 'tiles' : 'list'
  } catch {
    return 'list'
  }
}
const view = ref<'tiles' | 'list'>(readView())
function selectView(value: 'tiles' | 'list'): void {
  view.value = value
  // Выбор — удобство отдельного устройства: недоступное хранилище не мешает работе.
  try {
    localStorage.setItem(VIEW_KEY, value)
  } catch {
    /* хранилище недоступно */
  }
}
/**
 * Строка списка вмещается от планшета; на телефоне список — те же карточки (Figma 630:7726),
 * поэтому переключателя там нет (630:7247). Выбор устройства не стирается: после расширения
 * окна возвращается прежнее представление.
 */
const wide = ref(false)
const wideQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(min-width: 768px)')
    : null
if (wideQuery) {
  wide.value = wideQuery.matches
  const onChange = (event: MediaQueryListEvent) => (wide.value = event.matches)
  wideQuery.addEventListener('change', onChange)
  onScopeDispose(() => wideQuery.removeEventListener('change', onChange))
}
const cardView = computed(() => (view.value === 'list' && wide.value ? 'list' : 'tiles'))
const views = [
  { value: 'list', label: 'Список' },
  { value: 'tiles', label: 'Плитки' },
] as const

/** Ручное обновление ленты: кнопка живёт в заголовке страницы. */
const refreshing = computed(() => query.isFetching.value && !query.isFetchingNextPage.value)
function refresh(): void {
  void query.refetch()
}
const loadedPages = computed(() => query.data.value?.pages.length ?? 0)
const refreshError = computed(() => query.isRefetchError.value)
const canRestorePages = computed(() => query.hasNextPage.value && !query.isError.value)
async function refreshOnReturn(): Promise<void> {
  if (!query.isFetchedAfterMount.value) await query.refetch()
}
async function restoreNextPage(): Promise<boolean> {
  const count = loadedPages.value
  const result = await query.fetchNextPage({ cancelRefetch: false })
  return !result.isError && loadedPages.value > count
}
defineExpose({
  refresh,
  refreshing,
  loadedAt,
  loadedPages,
  cards,
  refreshError,
  canRestorePages,
  restoreNextPage,
  refreshOnReturn,
})
</script>

<template>
  <section aria-labelledby="risk-feed-title" class="@container flex flex-col gap-4 md:gap-5">
    <div class="feed-toolbar">
      <slot name="filters" />
      <div class="feed-view flex items-center justify-between gap-4">
        <h2
          id="risk-feed-title"
          class="text-xl leading-7 font-semibold text-ink max-md:sr-only lg:sr-only"
        >
          Активные риски
        </h2>
        <p class="sr-only">Сначала важные ↓</p>
        <div
          class="flex gap-1 rounded-full bg-panel p-1 max-md:hidden"
          role="group"
          aria-label="Представление"
        >
          <button
            v-for="item in views"
            :key="item.value"
            type="button"
            :aria-pressed="view === item.value"
            :class="[
              'min-h-9 min-w-[85px] rounded-full px-3 text-sm leading-5 font-medium',
              view === item.value ? 'bg-paper text-ink shadow-sm' : 'text-ink hover:bg-paper/50',
            ]"
            @click="selectView(item.value)"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
    </div>

    <UiAlert v-if="query.isRefetchError.value" tone="warning" title="Не удалось обновить данные">
      Показан последний успешный снимок<template v-if="loadedAt"> ({{ loadedAt }})</template>.
      Прежние значения не заменены нулями.
    </UiAlert>

    <div
      v-if="query.isPending.value"
      :class="
        view === 'tiles'
          ? 'grid gap-x-4 gap-y-5 lg:@[560px]:grid-cols-2 lg:@[900px]:grid-cols-3'
          : 'flex flex-col gap-3'
      "
      role="status"
      aria-label="Загрузка рисков"
    >
      <div
        v-for="index in 3"
        :key="index"
        class="rounded-[14px] border border-hairline bg-paper p-5"
      >
        <UiSkeleton class="h-7 w-28" />
        <UiSkeleton class="mt-4 h-6 w-48" />
        <UiSkeleton class="mt-3 h-4 w-full max-w-xl" />
        <UiSkeleton class="mt-8 h-16 w-full" />
      </div>
    </div>

    <UiErrorState
      v-else-if="query.isLoadingError.value"
      :error="query.error.value"
      title="Не удалось загрузить риски"
      @retry="query.refetch()"
    />

    <UiCard
      v-else-if="!cards.length && sourceMissing && canConnectSource && resumeSourceSetup"
      class="grid grid-cols-[minmax(0,1fr)_84px] items-center gap-x-2 gap-y-2.5 rounded-[24px] border-transparent p-4 md:grid-cols-[24px_minmax(0,1fr)_120px] md:gap-x-3 md:p-5 lg:grid-cols-[24px_minmax(0,1fr)_192px] lg:p-8"
      :padded="false"
    >
      <h2
        class="col-span-2 flex items-start gap-2 text-xl leading-[26px] font-semibold text-ink md:gap-3"
      >
        <UiIcon name="link-off" class="size-6 shrink-0" aria-hidden="true" />
        Источник сообщений не подключён
      </h2>
      <p class="col-span-2 text-[15px] leading-[22px] text-ink md:col-span-1 md:col-start-2">
        Подключите источник, чтобы видеть риски в переписке.
        <template v-if="sourceQuota">{{ sourceQuota }}</template>
      </p>
      <RouterLink
        :to="{ name: 'onboarding' }"
        class="inline-flex min-h-10 items-center justify-center justify-self-start rounded-button border border-line bg-paper px-4 text-center text-[15px] font-semibold text-ink hover:bg-canvas max-md:w-full max-md:max-w-[228px] md:col-start-2 md:min-w-[214px]"
      >
        Подключить источник
      </RouterLink>
      <img
        :src="disconnectedSource"
        width="192"
        height="128"
        class="h-auto w-[84px] shrink-0 justify-self-end md:col-start-3 md:row-span-3 md:row-start-1 md:w-[120px] lg:w-[192px]"
        alt=""
      />
    </UiCard>

    <UiCard v-else-if="!cards.length && sourceMissing" :padded="false">
      <UiEmptyState
        title="Источник сообщений не подключён"
        :description="
          canConnectSource
            ? 'Radar пока не получает переписку, поэтому рисков нет. Подключите Telegram: первые риски появятся вместе с сообщениями.'
            : 'Radar пока не получает переписку, поэтому рисков нет. Источник подключает владелец организации в разделе «Интеграции».'
        "
      >
        <template #icon>
          <UiIcon name="link-off" class="size-12" />
        </template>
        <template v-if="canConnectSource" #actions>
          <RouterLink
            :to="{ name: 'integrations' }"
            class="inline-flex h-input items-center justify-center rounded-button bg-brand px-6 text-field leading-5 font-medium text-white hover:bg-brand-dark"
          >
            Подключить источник
          </RouterLink>
        </template>
      </UiEmptyState>
    </UiCard>

    <UiCard v-else-if="!cards.length && status" :padded="false">
      <UiEmptyState
        :title="status === 'OPEN' ? 'Новых рисков нет' : 'Нет рисков в работе'"
        description="В этой вкладке сейчас пусто. Откройте «Все риски», чтобы увидеть остальные активные ситуации."
      >
        <template #icon>
          <UiIcon name="check-circle" class="size-12" />
        </template>
      </UiEmptyState>
    </UiCard>

    <UiCard v-else-if="!cards.length" :padded="false">
      <UiEmptyState
        title="Сейчас всё под контролем"
        description="Активных рисков нет. Новые ситуации появятся здесь автоматически: мы продолжаем проверять переписку."
      >
        <template #icon>
          <UiIcon name="check-circle" class="size-12" />
        </template>
      </UiEmptyState>
    </UiCard>

    <template v-else>
      <ul
        :class="
          cardView === 'tiles'
            ? 'grid gap-x-4 gap-y-5 lg:@[560px]:grid-cols-2 lg:@[900px]:grid-cols-3'
            : 'flex flex-col gap-3'
        "
        aria-label="Список активных рисков"
      >
        <RiskCard
          v-for="card in cards"
          :key="card.id"
          :card="card"
          :time-zone="timeZone"
          :view="cardView"
          :location-names="locationNames"
        />
      </ul>
      <div class="flex flex-col items-center gap-2 pt-1 pb-2 text-center text-muted">
        <UiAlert
          v-if="query.isFetchNextPageError.value"
          tone="warning"
          title="Не удалось загрузить ещё риски"
        >
          Уже загруженные риски остаются в списке.
        </UiAlert>
        <UiButton
          v-if="query.hasNextPage.value"
          variant="secondary"
          :loading="query.isFetchingNextPage.value"
          @click="query.fetchNextPage()"
        >
          {{ query.isFetchNextPageError.value ? 'Повторить загрузку' : 'Показать ещё' }}
        </UiButton>
        <p v-else class="text-sm leading-5">
          {{
            status
              ? 'Это все риски этой вкладки по выбранным фильтрам.'
              : 'Это все активные риски по выбранным фильтрам.'
          }}
        </p>
        <p class="text-xs leading-[18px]">
          LidRadar помогает выбрать следующий шаг. Решение и ответ клиенту — за вами.
        </p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.feed-toolbar {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
@media (min-width: 1024px) {
  .feed-toolbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    padding: 12px;
    border: 1px solid white;
    border-radius: 28px;
    background: #ffffff7a;
    box-shadow: 0 4px 16px #3c587d0e;
  }
}
@media (max-width: 767px) {
  .feed-view {
    display: none;
  }
}
</style>
