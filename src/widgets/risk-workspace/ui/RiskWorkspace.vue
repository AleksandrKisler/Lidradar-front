<script setup lang="ts">
import readOnlyIcon from './assets/read-only.svg?no-inline'
/**
 * Рабочее пространство риска: причина, контекст переписки и сделки,
 * рекомендация, история и команды на одном маршруте.
 *
 * Команды показываются по последнему снимку и правам роли, но окончательное
 * решение принимает сервер: после каждой команды карточка перечитывается и
 * кнопки пересчитываются. Ошибка одной команды не скрывает контекст.
 */
import { computed, nextTick, onBeforeUnmount, shallowRef, toRef, watch } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { useRealtimeState } from '@/shared/api'
import {
  formatDateTime,
  formatDayTime,
  formatLongDateTime,
  parseInstant,
  useMediaQuery,
} from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiCard,
  UiErrorState,
  UiGlyph,
  UiIcon,
  UiSkeleton,
  UiSpinner,
} from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import { useLocationsQuery } from '@/entities/location'
import {
  RiskSeverityBadge,
  externalLinkUnavailableLabel,
  opportunityStageLabel,
  stageSourceLabel,
  toRiskWorkspace,
  useOpportunityDetailQuery,
  useRiskDetailQuery,
} from '@/entities/risk'
import {
  AcknowledgeRiskButton,
  EnsureRecommendationButton,
  ResolveRiskButton,
} from '@/features/risk-commands'
import { OpenConversationButton, RecordActionForm } from '@/features/record-action'
import { RecordOutcomeForm } from '@/features/record-outcome'
import { ConfirmRevenueButton, type RevenueEvidence } from '@/features/confirm-revenue'
import { RiskFeedbackPanel } from '@/features/risk-feedback'
import { StageChangeControl } from '@/features/change-opportunity-stage'
import RiskHistory, { type RiskTimelineEntry } from './RiskHistory.vue'

const props = defineProps<{
  tenantId: string
  riskId: string
  /** Куда ведёт «← Radar»; ссылка и «Обновить» стоят в одной строке над карточкой. */
  backTo?: RouteLocationRaw | undefined
  backLabel?: string | undefined
  returnPath?: string | undefined
}>()

const session = useSessionStore()
const organization = useOrganizationQuery(toRef(props, 'tenantId'))
const locations = useLocationsQuery(toRef(props, 'tenantId'))
const query = useRiskDetailQuery(toRef(props, 'tenantId'), toRef(props, 'riskId'))

const realtime = useRealtimeState()
/** Автообновление недоступно: красная точка у кнопки обновления (Figma 256:2511). */
const autoRefreshDown = computed(() => realtime.value === 'backoff' || realtime.value === 'offline')

const companyTimeZone = computed(() => organization.data.value?.defaultTimezone ?? null)
const timeZone = computed(() => companyTimeZone.value ?? 'UTC')
const vm = computed(() => (query.data.value ? toRiskWorkspace(query.data.value) : null))
/** Имя точки — только по её идентификатору из списка точек; иначе не показывается. */
const locationName = computed(() => {
  const id = vm.value?.locationId
  return id ? (locations.data.value?.find((location) => location.id === id)?.name ?? null) : null
})

// Раскладка: от lg (Tailwind, 64rem) — две колонки, уже — один столбец в порядке экрана.
const wideQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(min-width: 64rem)')
    : null
const wide = shallowRef(wideQuery?.matches ?? true)
// Перенос узла между контейнерами (и display:none у прежнего) снимает фокус ещё до события
// смены ширины, поэтому последний сфокусированный элемент запоминается заранее; щелчок мимо
// полей забывает его, чтобы не отнимать фокус у пользователя.
let lastFocused: HTMLElement | null = null
const rememberFocus = (event: FocusEvent) => {
  lastFocused = event.target instanceof HTMLElement ? event.target : null
}
const forgetFocus = () => {
  lastFocused = null
}
function syncWide(event: MediaQueryListEvent): void {
  wide.value = event.matches
  void nextTick(() => {
    const active = document.activeElement
    if (lastFocused?.isConnected && (!active || active === document.body)) {
      lastFocused.focus({ preventScroll: true })
    }
  })
}
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', rememberFocus)
  document.addEventListener('pointerdown', forgetFocus, true)
}
wideQuery?.addEventListener('change', syncWide)
onBeforeUnmount(() => {
  wideQuery?.removeEventListener('change', syncWide)
  document.removeEventListener('focusin', rememberFocus)
  document.removeEventListener('pointerdown', forgetFocus, true)
})

type SectionName =
  'conversation' | 'recommendation' | 'work' | 'money' | 'stage' | 'history' | 'assessment'
// Same-adaptive approved order: tablet retains Work/History before the money block.
const tablet = useMediaQuery('(min-width: 768px)')
const narrowOrder = computed<SectionName[]>(() =>
  tablet.value
    ? ['conversation', 'work', 'history', 'money', 'recommendation', 'stage', 'assessment']
    : ['conversation', 'money', 'recommendation', 'work', 'history', 'stage', 'assessment'],
)
watch(tablet, () => {
  void nextTick(() => {
    if (lastFocused?.isConnected && document.activeElement === document.body) {
      lastFocused.focus({ preventScroll: true })
    }
  })
})
const flatEl = shallowRef<HTMLElement | null>(null)
const leftEl = shallowRef<HTMLElement | null>(null)
const asideTopEl = shallowRef<HTMLElement | null>(null)
const asideRestEl = shallowRef<HTMLElement | null>(null)
const bottomEl = shallowRef<HTMLElement | null>(null)
const asNode = (value: unknown): HTMLElement | null => (value instanceof HTMLElement ? value : null)
const setFlat = (value: unknown) => (flatEl.value = asNode(value))
const setLeft = (value: unknown) => (leftEl.value = asNode(value))
const setAsideTop = (value: unknown) => (asideTopEl.value = asNode(value))
const setAsideRest = (value: unknown) => (asideRestEl.value = asNode(value))
const setBottom = (value: unknown) => (bottomEl.value = asNode(value))
const layoutReady = computed(() =>
  [flatEl, leftEl, asideTopEl, asideRestEl, bottomEl].every((target) => target.value !== null),
)
/** Куда секция попадает сейчас; порядок в шаблоне задаёт порядок внутри контейнера. */
function targetFor(name: SectionName): HTMLElement {
  if (!wide.value) return flatEl.value!.querySelector<HTMLElement>(`[data-section-slot="${name}"]`)!
  switch (name) {
    case 'conversation':
    case 'work':
    case 'history':
      return leftEl.value!
    case 'money':
      return asideTopEl.value!
    case 'assessment':
      return bottomEl.value!
    default:
      return asideRestEl.value!
  }
}

const canManage = computed(() => session.can('risks.manage'))
const canAct = computed(() => session.can('action.manage'))
const canRecordOutcome = computed(() => session.can('outcome.manage'))
const canConfirmRevenue = computed(() => session.can('revenue.confirm'))
const canReadConversation = computed(() => session.can('conversation.read'))
const canManageOpportunity = computed(() => session.can('opportunity.manage'))

const actionForm = shallowRef<InstanceType<typeof RecordActionForm> | null>(null)
const outcomeForm = shallowRef<InstanceType<typeof RecordOutcomeForm> | null>(null)
const feedbackPanel = shallowRef<InstanceType<typeof RiskFeedbackPanel> | null>(null)
const workScope = computed(() => JSON.stringify([session.user?.id, props.tenantId, props.riskId]))
const actionVisible = computed(
  () => canAct.value && (!!vm.value?.isActive || !!actionForm.value?.recoveryVisible),
)
const outcomeVisible = computed(
  () =>
    canRecordOutcome.value &&
    !!vm.value?.opportunityId &&
    (!!vm.value.isActive || !!outcomeForm.value?.recoveryVisible),
)

// Сделка читается отдельно: полная история этапов есть только в её ответе.
const opportunity = useOpportunityDetailQuery(toRef(props, 'tenantId'), () =>
  canManageOpportunity.value ? (vm.value?.opportunityId ?? null) : null,
)
/** Текущий этап — из ответа сделки; до его загрузки — из снимка карточки. */
const currentStage = computed(
  () => opportunity.data.value?.opportunity.stage ?? query.data.value?.opportunity?.stage ?? null,
)

/** Цепочка для атрибуции «возвращённая выручка» из снимка карточки. */
const revenueEvidence = computed<RevenueEvidence | null>(() => {
  const current = vm.value
  if (!current?.opportunityId) return null
  return {
    riskId: current.id,
    opportunityId: current.opportunityId,
    contactName: current.contactName,
    serviceName: current.serviceName,
    currency: current.money?.currency ?? organization.data.value?.defaultCurrency ?? 'RUB',
    suggestedAmount: current.potentialAmount,
    actions: current.history.filter((entry) => entry.kind === 'action'),
    outcome: current.history.find((entry) => entry.kind === 'outcome') ?? null,
    timeZone: timeZone.value,
  }
})

/** События для истории: обнаружение, этапы сделки (если прочитаны), действия и исход. */
const timeline = computed<RiskTimelineEntry[]>(() => {
  const current = vm.value
  if (!current) return []
  const entries: RiskTimelineEntry[] = [
    {
      id: current.id,
      kind: 'detected',
      title: 'Риск обнаружен',
      detail: current.reason,
      createdAt: current.detectedAt,
    },
  ]
  for (const stage of opportunity.data.value?.stageHistory ?? []) {
    entries.push({
      id: stage.id,
      kind: 'stage',
      title: stage.fromStage
        ? `Этап: ${opportunityStageLabel(stage.fromStage)} → ${opportunityStageLabel(stage.toStage)}`
        : `Сделка создана · ${opportunityStageLabel(stage.toStage)}`,
      detail:
        stageSourceLabel(stage.source) +
        (stage.confidence !== null ? ` · уверенность ${Math.round(stage.confidence * 100)} %` : ''),
      createdAt: stage.createdAt,
    })
  }
  for (const entry of current.history) {
    entries.push({
      id: entry.id,
      kind: entry.kind,
      title: entry.label,
      detail: entry.kind === 'outcome' ? 'Исход клиента' : 'Выполненное действие',
      createdAt: entry.createdAt,
    })
  }
  return entries
})

/** Последний переход этапа одной строкой (Figma 212:2665). */
const stageNote = computed(() => {
  const latest = [...(opportunity.data.value?.stageHistory ?? [])].sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  )[0]
  if (!latest) return null
  const when = dayTime(latest.createdAt)
  return latest.fromStage ? `Изменена ${when}` : `Создана ${when}`
})

function dayTime(value: string | null): string | null {
  return value ? formatDayTime(value, timeZone.value) : null
}
function fullDate(value: string | null): string | null {
  const instant = parseInstant(value)
  return instant ? formatLongDateTime(instant, timeZone.value) : null
}
const dueDate = computed(() => fullDate(vm.value?.dueAt ?? null))
const detectedDate = computed(() => fullDate(vm.value?.detectedAt ?? null))

function absolute(value: string | null): string | null {
  return value ? formatDateTime(value, timeZone.value) : null
}

const messageAuthor = computed(() => {
  switch (vm.value?.lastMessage?.direction) {
    case 'INCOMING':
      return vm.value.contactName || 'Клиент'
    case 'OUTGOING':
      return 'Вы'
    default:
      return 'Система'
  }
})

const unavailableText = computed(() =>
  vm.value ? externalLinkUnavailableLabel(vm.value.externalUnavailableReason) : null,
)
</script>

<template>
  <!-- D4: карточки24 и интервалы16/20; API-время сохраняет контрактный смысл. -->
  <div class="risk-workspace flex flex-col gap-4">
    <div class="flex items-center justify-between gap-3">
      <RouterLink
        v-if="backTo"
        :to="backTo"
        class="inline-flex min-h-11 items-center gap-2 rounded-button text-[15px] leading-[22px] font-semibold text-link hover:underline"
      >
        <UiIcon name="arrow-back" class="size-4" />{{ backLabel ?? 'К рискам' }}
      </RouterLink>
      <span v-else />
      <button
        type="button"
        class="relative flex size-[46px] shrink-0 items-center justify-center rounded-full border border-line bg-paper text-ink hover:bg-canvas disabled:opacity-60"
        :aria-busy="query.isFetching.value || undefined"
        :aria-disabled="query.isFetching.value || undefined"
        :title="autoRefreshDown ? 'Автообновление недоступно: обновляйте вручную' : undefined"
        @click="!query.isFetching.value && query.refetch()"
      >
        <UiSpinner v-if="query.isFetching.value" class="size-5" />
        <UiGlyph v-else name="refresh" class="size-5" />
        <span class="sr-only">Обновить</span>
        <span
          v-if="autoRefreshDown"
          class="absolute top-[1px] right-[1px] size-3 rounded-full border-2 border-paper bg-danger"
          aria-hidden="true"
        />
      </button>
    </div>
    <div
      v-if="query.isPending.value"
      role="status"
      aria-label="Загрузка риска"
      class="flex flex-col gap-5"
    >
      <UiSkeleton class="h-5 w-48" />
      <UiSkeleton class="h-9 w-72" />
      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_408px]">
        <UiCard><UiSkeleton class="h-40 w-full" /></UiCard>
        <UiCard><UiSkeleton class="h-40 w-full" /></UiCard>
      </div>
    </div>

    <!-- Ошибка без снимка — экран ошибки; ошибка при обновлении оставляет снимок с пометкой. -->
    <UiErrorState
      v-else-if="!vm"
      :error="query.error.value"
      title="Не удалось загрузить риск"
      @retry="query.refetch()"
    />

    <article v-else aria-labelledby="risk-title" class="flex flex-col gap-5">
      <UiAlert v-if="query.isError.value" tone="warning" title="Не удалось обновить данные">
        Показан последний успешный снимок.
      </UiAlert>

      <!-- Ситуация (Figma «Ситуация · Тип, клиент и ожидание») -->
      <section
        class="risk-situation flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
        aria-labelledby="risk-reason-title"
      >
        <div class="risk-heading flex flex-col gap-4">
          <div
            class="risk-heading-row flex flex-col gap-4 md:flex-row-reverse md:items-start md:justify-between md:gap-6"
          >
            <div class="flex shrink-0 items-center gap-2">
              <RiskSeverityBadge :severity="vm.severity" />
              <span class="text-[15px] leading-[22px] font-semibold whitespace-nowrap text-ink">{{
                vm.statusLabel
              }}</span>
            </div>
            <div class="flex min-w-0 flex-col gap-2">
              <h1
                id="risk-title"
                class="min-w-0 text-[32px] leading-10 font-semibold break-words text-ink lg:text-[44px] lg:leading-[54px]"
              >
                {{ vm.typeLabel }}
              </h1>
              <p class="risk-client text-[20px] leading-[26px] font-semibold text-ink">
                {{ vm.contactName
                }}<template v-if="vm.serviceName"> · {{ vm.serviceName }}</template
                ><template v-else> · Услуга не уточнена</template
                ><template v-if="locationName"> · {{ locationName }}</template>
              </p>
            </div>
          </div>
          <h2 id="risk-reason-title" class="sr-only">Почему это риск</h2>
          <p class="text-base leading-[22px] text-muted">{{ vm.reason }}</p>
        </div>
        <div class="risk-situation-divider h-px bg-line" aria-hidden="true" />
        <div
          class="risk-metrics flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6"
        >
          <dl class="grid flex-1 grid-cols-2 gap-x-4 gap-y-3 md:gap-x-8">
            <!-- dueAt — срок по правилу, а не начало ожидания: длительность не вычисляется. -->
            <div class="flex min-w-0 flex-col gap-1">
              <dt class="flex items-start gap-2 text-sm leading-5 text-muted">Срок по правилу</dt>
              <dd
                class="text-[22px] leading-7 font-semibold text-ink lg:text-[28px] lg:leading-[34px]"
              >
                <time v-if="dueDate" :datetime="vm.dueAt">{{ dueDate }}</time>
                <span v-else class="text-muted">Не указан</span>
              </dd>
              <dd v-if="!companyTimeZone" class="text-xs leading-[18px] text-muted">
                Часовой пояс компании недоступен
              </dd>
            </div>
            <div class="flex min-w-0 flex-col gap-1">
              <dt class="flex items-start gap-2 text-sm leading-5 text-muted">Риск обнаружен</dt>
              <dd
                class="text-[22px] leading-7 font-semibold text-ink lg:text-[28px] lg:leading-[34px]"
              >
                <time v-if="detectedDate" :datetime="vm.detectedAt">{{ detectedDate }}</time>
                <span v-else class="text-muted">Не указан</span>
              </dd>
            </div>
            <div v-if="vm.acknowledgedAt" class="flex min-w-0 flex-col gap-1">
              <dt class="text-sm leading-5 text-muted">В работе с</dt>
              <dd class="text-lg leading-6 font-medium text-ink">
                {{ absolute(vm.acknowledgedAt) }}
              </dd>
            </div>
            <div v-if="vm.actedAt" class="flex min-w-0 flex-col gap-1">
              <dt class="text-sm leading-5 text-muted">Действие</dt>
              <dd class="text-lg leading-6 font-medium text-ink">{{ absolute(vm.actedAt) }}</dd>
            </div>
            <div v-if="vm.resolvedAt" class="flex min-w-0 flex-col gap-1">
              <dt class="text-sm leading-5 text-muted">Закрыт</dt>
              <dd class="text-lg leading-6 font-medium text-ink">{{ absolute(vm.resolvedAt) }}</dd>
            </div>
          </dl>
          <div class="risk-metrics-divider hidden h-px bg-line" aria-hidden="true" />
          <div
            v-if="vm.isActive && canManage && vm.status === 'OPEN'"
            class="risk-ack shrink-0 lg:w-[172px]"
          >
            <AcknowledgeRiskButton :risk-id="vm.id" />
          </div>
        </div>
        <p v-if="!vm.isActive" class="text-sm text-muted">
          Риск закрыт. Новые действия по риску недоступны.
        </p>
      </section>

      <!--
        Порядок DOM = порядок фокуса. Секции рендерятся один раз и «переезжают» между
        контейнерами (Teleport сохраняет экземпляры, черновики форм не теряются):
        узко — один столбец в порядке экрана, от lg — две колонки и оценка под ними.
      -->
      <div
        class="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_408px] lg:gap-5 lg:items-start"
      >
        <div :ref="setFlat" data-slot="flat" class="contents lg:hidden">
          <div
            v-for="section in narrowOrder"
            :key="section"
            :data-section-slot="section"
            class="contents"
          />
        </div>
        <div :ref="setLeft" data-slot="left" class="hidden min-w-0 flex-col gap-4 lg:flex" />
        <aside class="hidden flex-col gap-4 lg:flex" aria-label="Действия по риску">
          <div :ref="setAsideTop" class="contents" />
          <div :ref="setAsideRest" class="contents" />
        </aside>
      </div>
      <div :ref="setBottom" class="hidden lg:contents" />

      <Teleport v-if="layoutReady" :to="targetFor('conversation')">
        <section
          class="flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="risk-context-title"
        >
          <div class="flex items-center justify-between gap-3">
            <h2 id="risk-context-title" class="text-[22px] leading-7 font-semibold text-ink">
              Переписка
            </h2>
            <p class="flex items-center gap-2 text-sm text-muted">
              <span class="flex size-4 items-center justify-center"
                ><img :src="readOnlyIcon" alt="" class="max-w-none" /></span
              >Только чтение
            </p>
          </div>
          <p class="-mt-3 text-[15px] leading-[22px] text-muted">
            {{
              [vm.providerLabel, vm.channelName].filter(Boolean).join(' · ') ||
              'Канал не определён'
            }}<template v-if="locationName"> · {{ locationName }}</template>
          </p>
          <blockquote
            v-if="vm.lastMessage"
            class="flex flex-col gap-2 rounded-control bg-canvas p-4 text-ink"
          >
            <p class="text-[15px] leading-[22px] font-semibold text-ink">
              {{ messageAuthor }} ·
              <time :datetime="vm.lastMessage.sentAt">{{ dayTime(vm.lastMessage.sentAt) }}</time>
            </p>
            <p class="text-base leading-6">
              <template v-if="vm.lastMessage.preview">{{ vm.lastMessage.preview }}</template>
              <span v-else class="text-muted">сообщение без текста</span>
            </p>
          </blockquote>
          <p v-else class="text-sm text-muted">Последнее сообщение недоступно.</p>

          <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
            <RouterLink
              v-if="vm.conversationId && canReadConversation"
              :to="{
                name: 'conversation',
                params: { conversationId: vm.conversationId },
                query: { riskReturn: props.returnPath },
              }"
              class="inline-flex min-h-10 items-center rounded-button border border-line px-4 text-[15px] leading-[22px] font-semibold text-ink hover:bg-panel"
              >Открыть переписку</RouterLink
            >
            <p v-if="!vm.conversationId" class="text-sm text-muted">
              Связанная переписка недоступна
            </p>
            <p v-if="vm.providerLabel === 'VK'" class="text-[15px] leading-[22px] text-muted">
              Ответ клиенту — от имени сообщества в VK.
            </p>
            <OpenConversationButton
              v-if="vm.externalUrl && vm.providerLabel !== 'VK'"
              :url="vm.externalUrl"
              :risk-id="vm.id"
              :can-record="canAct && vm.isActive"
            />
            <template v-else-if="vm.providerLabel !== 'VK'">
              <UiButton
                variant="secondary"
                class="md:w-[252px]"
                disabled
                :aria-describedby="unavailableText ? 'telegram-unavailable' : undefined"
              >
                Открыть в Telegram
              </UiButton>
              <p
                v-if="unavailableText"
                id="telegram-unavailable"
                class="max-w-sm text-sm leading-5 text-muted"
              >
                {{ unavailableText }}. Читайте переписку в LidRadar.
              </p>
            </template>
          </div>
        </section>
      </Teleport>
      <Teleport v-if="layoutReady" :to="targetFor('recommendation')">
        <section
          class="flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="risk-recommendation-title"
        >
          <h2 id="risk-recommendation-title" class="text-[22px] leading-7 font-semibold text-ink">
            Рекомендация по типу риска
          </h2>
          <p v-if="vm.recommendation" class="text-base leading-6 text-ink">
            {{ vm.recommendation }}
          </p>
          <template v-else>
            <p class="text-sm leading-5 text-muted">
              {{
                canManage && vm.isActive
                  ? 'Получите рекомендацию по типу риска.'
                  : 'Рекомендации по этому риску пока нет.'
              }}
            </p>
            <div class="risk-card-action">
              <EnsureRecommendationButton v-if="canManage && vm.isActive" :risk-id="vm.id" />
            </div>
          </template>
        </section>
      </Teleport>
      <Teleport v-if="layoutReady" :to="targetFor('work')">
        <section
          v-show="actionVisible || outcomeVisible"
          class="flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="risk-work-title"
        >
          <h2 id="risk-work-title" class="text-[22px] leading-7 font-semibold text-ink">
            Работа по риску
          </h2>
          <p v-if="vm.isActive" class="text-sm leading-5 text-muted">
            Запишите выполненное действие, затем — реакцию клиента.
          </p>
          <div class="grid gap-6 md:grid-cols-2">
            <section v-if="canAct" v-show="actionVisible" aria-labelledby="risk-action-title">
              <h3 id="risk-action-title" class="sr-only">
                {{ vm.isActive ? 'Записать действие' : 'Проверить незавершённое действие' }}
              </h3>
              <RecordActionForm
                ref="actionForm"
                :key="workScope"
                :risk-id="vm.id"
                :disabled="!vm.isActive"
              />
            </section>
            <section
              v-if="canRecordOutcome && vm.opportunityId"
              v-show="outcomeVisible"
              aria-labelledby="risk-outcome-title"
            >
              <h3 id="risk-outcome-title" class="sr-only">
                {{ vm.isActive ? 'Записать исход' : 'Проверить незавершённый исход' }}
              </h3>
              <RecordOutcomeForm
                ref="outcomeForm"
                :key="JSON.stringify([workScope, vm.opportunityId])"
                :risk-id="vm.id"
                :opportunity-id="vm.opportunityId"
                :disabled="!vm.isActive"
              />
            </section>
          </div>
        </section>
      </Teleport>
      <Teleport v-if="layoutReady" :to="targetFor('money')">
        <section
          class="flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="risk-money-title"
        >
          <h2
            id="risk-money-title"
            class="flex items-center gap-2 text-[22px] leading-7 font-semibold text-ink"
          >
            Потенциал сделки
          </h2>
          <div class="flex flex-col gap-4">
            <p class="text-[32px] leading-10 font-semibold text-ink tabular-nums">
              {{ vm.money?.potential ?? 'Сумма не определена' }}
            </p>
            <p class="text-sm leading-5 text-muted">Оценка сделки под риском</p>
          </div>
          <div class="h-px bg-line" aria-hidden="true" />
          <dl class="flex flex-col gap-1">
            <dt class="text-[15px] leading-[22px] font-semibold text-ink">
              Подтверждённо возвращено
            </dt>
            <dd class="text-base leading-6 font-medium text-ink tabular-nums">
              {{ vm.money?.confirmedRecovered ?? 'Нет подтверждений' }}
            </dd>
          </dl>
          <div v-if="canConfirmRevenue && revenueEvidence" class="risk-card-action">
            <ConfirmRevenueButton :evidence="revenueEvidence" />
          </div>
          <p class="text-sm leading-5 text-muted">
            Исход «Оплатил» сам по себе не подтверждает оплату.
          </p>
        </section>
      </Teleport>
      <Teleport v-if="layoutReady" :to="targetFor('stage')">
        <section
          v-if="(vm.opportunityId && canManageOpportunity) || (vm.isActive && canManage)"
          class="flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="stages-title"
        >
          <h2 id="stages-title" class="text-[22px] leading-7 font-semibold text-ink">
            Этап сделки
          </h2>
          <template v-if="vm.opportunityId && canManageOpportunity">
            <div v-if="opportunity.isPending.value" role="status" aria-label="Загрузка этапов">
              <UiSkeleton class="h-10 w-full" />
            </div>
            <UiErrorState
              v-else-if="opportunity.isError.value"
              :error="opportunity.error.value"
              title="Не удалось загрузить историю этапов"
              @retry="opportunity.refetch()"
            />
            <template v-else-if="opportunity.data.value">
              <p class="flex items-baseline justify-between gap-3 text-sm leading-5">
                <span class="text-muted">Сейчас</span>
                <span class="text-base font-semibold text-ink" data-testid="opportunity-stage">{{
                  currentStage ? opportunityStageLabel(currentStage) : 'сделка не создана'
                }}</span>
              </p>
              <StageChangeControl
                :risk-id="vm.id"
                :opportunity-id="vm.opportunityId"
                :current-stage="opportunity.data.value.opportunity.stage"
              />
              <p v-if="stageNote" class="text-sm leading-5 text-muted">{{ stageNote }}</p>
            </template>
          </template>
          <div v-if="vm.isActive && canManage" class="border-t border-line pt-4">
            <ResolveRiskButton :risk-id="vm.id" />
          </div>
        </section>
      </Teleport>
      <Teleport v-if="layoutReady" :to="targetFor('history')">
        <section
          class="rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="risk-history-title"
        >
          <RiskHistory :entries="timeline" :time-zone="timeZone" />
        </section>
      </Teleport>
      <Teleport v-if="layoutReady" :to="targetFor('assessment')">
        <section
          v-if="canManage && session.can('risks.read')"
          v-show="vm.isActive || feedbackPanel?.hasAssessmentContent"
          class="flex flex-col gap-4 rounded-card bg-paper shadow-[0_4px_16px_#3c587d0e] p-5 md:p-6"
          aria-labelledby="risk-feedback-title"
        >
          <h2
            id="risk-feedback-title"
            :class="
              !vm.isActive && feedbackPanel?.hasSavedAssessment
                ? 'sr-only'
                : 'text-[22px] leading-7 font-semibold text-ink'
            "
          >
            Оценка сигнала
          </h2>
          <p v-if="vm.isActive" class="text-sm leading-5 text-muted">
            Верно ли Radar определил ситуацию? Оценка помогает уточнять правила.
          </p>
          <RiskFeedbackPanel
            ref="feedbackPanel"
            :key="workScope"
            :tenant-id="props.tenantId"
            :risk-id="vm.id"
            :is-active="vm.isActive"
          />
        </section>
      </Teleport>
    </article>
  </div>
</template>

<style scoped>
@media (min-width: 768px) and (max-width: 1023px) {
  .risk-workspace {
    gap: 20px;
  }
  .risk-situation {
    gap: 20px;
    padding: 0;
    background: transparent;
    box-shadow: none;
  }
  .risk-heading,
  .risk-heading-row {
    gap: 7px;
  }
  .risk-heading-row {
    flex-direction: column;
  }
  .risk-heading-row > div:first-child {
    min-height: 26px;
  }
  .risk-heading-row > div:last-child {
    gap: 7px;
  }
  .risk-heading h1 {
    font-size: 36px;
    line-height: 43px;
  }
  .risk-client {
    font-size: 17px;
    line-height: 24px;
  }
  .risk-heading > p {
    line-height: 24px;
  }
  .risk-situation-divider {
    display: none;
  }
  .risk-metrics {
    gap: 12px;
    padding: 20px;
    border-radius: 20px;
    background: var(--color-paper);
  }
  .risk-metrics dl {
    column-gap: 16px;
  }
  .risk-metrics dl > div:first-child dd:nth-child(2) {
    line-height: 34px;
  }
  .risk-metrics dl > div:first-child dd:last-child {
    font-size: 14px;
    line-height: 20px;
  }
  .risk-metrics dl > div:nth-child(2) dd {
    line-height: 30px;
  }
  .risk-metrics-divider {
    display: block;
  }
  .risk-ack {
    width: 175px;
  }
}

@media (min-width: 768px) {
  .risk-card-action :deep(button) {
    width: auto;
  }
}
</style>
