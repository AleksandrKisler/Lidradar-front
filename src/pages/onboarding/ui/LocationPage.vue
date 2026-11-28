<script setup lang="ts">
import continueArrow from './assets/continue-arrow.svg'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { isApiError, isUnknownResult } from '@/shared/api'
import {
  UiButton,
  UiSheetDialog,
  UiErrorState,
  UiGlyph,
  UiIcon,
  UiPageIntro,
  UiSpinner,
} from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { isOnboardingStepDone, timeZoneLabel, useOrganizationQuery } from '@/entities/organization'
import { defaultWeek, useLocationsQuery, type DayDraft, type Location } from '@/entities/location'
import { LocationFormDialog } from '@/features/manage-locations'
import { TariffConditions } from '@/features/organization/select-tariff'
import { useOnboardingNavigation } from '../model/navigation'
import { useOnboardingTariffAction } from '../model/tariff-action'
import V2ScheduleFields from './V2ScheduleFields.vue'
import {
  blockReasonText,
  draftErrors,
  isDraftValid,
  useLocationStep,
  type LocationCreateDraft,
} from '../model/location-step'
import { useOnboardingState } from '../model/state'
import { tariffLabel, useOnboardingTariff } from '../model/tariff'

const router = useRouter()
const navigation = useOnboardingNavigation()
const session = useSessionStore()
const commandContext = () =>
  `${session.user?.id ?? ''}|${session.tenantId ?? ''}|${session.role ?? ''}`
const hasLocationAccess = computed(() => session.can('location.manage'))
const canCompare = computed(() => session.can('organization.manage'))
const tenantId = computed(() => session.tenantId ?? '')
const organization = useOrganizationQuery(() => session.tenantId)
const locations = useLocationsQuery(() => session.tenantId)
const conditionsOpen = ref(false)
const { current: tariff } = useOnboardingTariff(() => session.tenantId, { catalog: false })
const { catalog } = useOnboardingTariff(() => (conditionsOpen.value ? session.tenantId : null))
const currentTariff = computed(() => tariff.data.value ?? navigation?.facts.value?.tariff)
const assignment = computed(() => currentTariff.value?.assignment)
const upgrade = computed(() => {
  if (!quotaFull.value) return null
  if (assignment.value?.tariffId === 'START') return 'Growth'
  if (assignment.value?.tariffId === 'GROWTH') return 'Pro'
  return null
})
const quotaFull = computed(
  () =>
    currentTariff.value?.locationLimit != null &&
    currentTariff.value.locationUsed >= currentTariff.value.locationLimit,
)
const quotaUnknown = computed(
  () => !tariff.data.value || tariff.isError.value || tariff.isFetching.value,
)
const occupiedQuota = computed(() => {
  const current = currentTariff.value
  if (!current?.assignment || current.locationLimit == null || !quotaFull.value) return null
  return `В ${tariffLabel(current.assignment.tariffId)} занято ${current.locationUsed} из ${current.locationLimit} точек.`
})
const quotaReason = computed(() =>
  quotaFull.value
    ? 'Достигнут лимит точек выбранного тарифа. Выберите другой тариф, чтобы добавить точку.'
    : quotaUnknown.value
      ? 'Проверяем доступный лимит точек.'
      : 'Добавить точку',
)

const step =
  useOnboardingState()?.location ??
  useLocationStep({
    tenantId: () => session.tenantId,
    userId: () => session.user?.id ?? null,
    role: () => session.role,
  })
watch(
  () => locations.data.value,
  (list) => {
    if (list) step.merge(list)
  },
  { immediate: true },
)
// При открытии шага — свежий список: незавершённая инициализация восстанавливается по серверным данным.
onMounted(() => {
  if (locations.data.value) void locations.refetch()
})
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})

const loading = computed(() => locations.isPending.value)
const loadFailed = computed(() => locations.isError.value && !locations.data.value)
const drafts = computed(() => step.drafts.value)
const selected = computed(() => step.selected.value)

/** Окно точки: создание (`location = null`) или изменение выбранной. */
const dialog = ref<{ open: boolean; location: Location | null }>({ open: false, location: null })
const dialogBusy = ref(false)
const retainedPreview = ref(false)
const conflictHidden = ref(false)
const createdPoint = shallowRef<Location | null>(null)
const pointsTitle = ref<HTMLElement | null>(null)
const conflictTitle = ref<HTMLElement | null>(null)
let closeFocus: 'list' | 'conflict' | null = null
const refreshRequired = ref(false)
let knownBeforeCreate = new Set<string>()
/** Метка контекста при открытии окна: поздний ответ другой организации не применяется. */
let dialogToken = -1
const busy = computed(() => step.busy.value !== null || dialogBusy.value)
/** Команда шага идёт: карточки приглушены целиком (Figma 10 — 0.55 слева, 0.60 справа), поля не сереют. */
const saving = computed(() => step.busy.value !== null)
const locked = computed(() => loading.value || busy.value || !hasLocationAccess.value)
const canOpenConditions = computed(
  () => hasLocationAccess.value && Boolean(assignment.value) && !busy.value && !dialog.value.open,
)
watch([busy, refreshRequired], ([working, requested]) => {
  if (working || !requested) return
  refreshRequired.value = false
  void navigation?.refresh()
})
function needsTariffRefresh(error: unknown): boolean {
  return isApiError(error) && error.httpStatus === 409 && error.code === 'TARIFF_SELECTION_REQUIRED'
}

// A quota refetch can temporarily disable the invoker exactly when the sheet closes.
// Keep native command guards, and restore only if focus has not moved elsewhere.
let dialogInvoker: HTMLElement | null = null
const pendingReturn = shallowRef<HTMLElement | null>(null)
function captureInvoker(event?: MouseEvent): void {
  pendingReturn.value = null
  closeFocus = null
  const target = event?.currentTarget ?? document.activeElement
  dialogInvoker = target instanceof HTMLElement ? target : null
}
function returnDialogFocus(): HTMLElement | null {
  if (closeFocus) {
    const target = closeFocus === 'conflict' ? conflictTitle.value : pointsTitle.value
    closeFocus = null
    return target
  }
  const target = dialogInvoker
  if (!target) return null
  if (!target.isConnected) return pointsTitle.value
  if (target.matches(':disabled')) {
    pendingReturn.value = target
    return null
  }
  return target
}
watch(
  pendingReturn,
  (target, _, cleanup) => {
    if (!target) return
    const cancelOnFocusMove = (event: FocusEvent) => {
      if (event.target !== target && event.target !== document.body) pendingReturn.value = null
    }
    document.addEventListener('focusin', cancelOnFocusMove)
    cleanup(() => document.removeEventListener('focusin', cancelOnFocusMove))
  },
  { flush: 'sync' },
)
watch(
  [pendingReturn, () => dialog.value.open, locked, quotaUnknown, quotaFull],
  () => {
    const target = pendingReturn.value
    if (!target) return
    if (
      dialog.value.open ||
      !target.isConnected ||
      (target.dataset.testid === 'add-location' && quotaFull.value)
    ) {
      pendingReturn.value = null
      if (!dialog.value.open && document.activeElement === document.body)
        pointsTitle.value?.focus({ preventScroll: true })
      return
    }
    if (target.matches(':disabled')) return
    const active = document.activeElement
    pendingReturn.value = null
    if (active === document.body || active === target) target.focus({ preventScroll: true })
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  pendingReturn.value = null
})

function openCreate(event?: MouseEvent): void {
  if (locked.value || quotaFull.value || quotaUnknown.value) return
  captureInvoker(event)
  retainedPreview.value = false
  knownBeforeCreate = new Set(drafts.value.map((draft) => draft.id))
  dialogToken = step.token()
  dialog.value = { open: true, location: null }
}
// Смена организации или пользователя закрывает окно: его форма относится к прежнему контексту.
watch(
  commandContext,
  () => {
    pendingReturn.value = null
    dialogInvoker = null
    closeFocus = null
    conditionsOpen.value = false
    discardWarning.value = null
    tariffInvoker.value = null
    createdPoint.value = null
    refreshRequired.value = false
    conflictHidden.value = false
    dialog.value = { open: false, location: null }
  },
  { flush: 'sync' },
)
function openEdit(id: string, event?: MouseEvent): void {
  if (locked.value) return
  const location = locations.data.value?.find((item) => item.id === id)
  if (!location) return
  captureInvoker(event)
  retainedPreview.value = false
  dialogToken = step.token()
  dialog.value = { open: true, location }
}
function onDialogSaved(location: Location): void {
  if (disposed || dialogToken !== step.token()) return
  if (dialog.value.location) step.applyPatched(location, dialogToken)
  else {
    step.retainedCreate.value = undefined
    createdPoint.value = location
    void completeWeek(location.id, () => step.addCreated(location, dialogToken))
    void tariff.refetch()
  }
}
async function completeWeek(id: string, write: () => Promise<boolean>): Promise<void> {
  const run = step.token()
  await write()
  if (run !== step.token() || disposed) return
  const draft = drafts.value.find((item) => item.id === id)
  if (needsTariffRefresh(draft?.error)) refreshRequired.value = true
}
function retryWeek(id: string): void {
  void completeWeek(id, () => step.initialize(id))
}
/** Unknown POST keeps the existing list reconciliation path. A confirmed 409 is separate. */
async function onDialogFailed(error: unknown, values?: LocationCreateDraft): Promise<void> {
  if (dialogToken !== step.token() || disposed) return
  if (needsTariffRefresh(error)) refreshRequired.value = true
  if (!dialog.value.location) void tariff.refetch()
  if (dialog.value.location) return
  if (
    isApiError(error) &&
    error.httpStatus === 409 &&
    error.code === 'TARIFF_STRUCTURE_LIMIT' &&
    values
  ) {
    step.retainedCreate.value = values
    conflictHidden.value = false
    closeFocus = 'conflict'
    dialog.value.open = false
    void locations.refetch()
    return
  }
  if (!isUnknownResult(error)) return
  const created = await step.reconcileCreate(knownBeforeCreate, dialogToken)
  void tariff.refetch()
  if (created && !disposed) dialog.value = { open: false, location: null }
}
function openRetainedPoint(event: MouseEvent): void {
  if (locked.value || !step.retainedCreate.value) return
  captureInvoker(event)
  retainedPreview.value = true
  dialogToken = step.token()
  dialog.value = { open: true, location: null }
}
function showPointList(): void {
  conflictHidden.value = true
  if (dialog.value.open) closeFocus = 'list'
  else void nextTick(() => pointsTitle.value?.focus())
}

const tariffInvoker = shallowRef<HTMLElement | null>(null)
const discardWarning = shallowRef<{
  run: number
  weeks: typeof step.editedWeeks.value
  point: LocationCreateDraft | undefined
} | null>(null)
const comparing = ref(false)
const warningOpen = computed({
  get: () => discardWarning.value !== null,
  set: (open: boolean) => {
    if (!open) discardWarning.value = null
  },
})
const returnToTariffInvoker = () => (tariffInvoker.value?.isConnected ? tariffInvoker.value : null)
function openConditions(invoker: HTMLElement): void {
  if (!canOpenConditions.value) return
  tariffInvoker.value = invoker
  conditionsOpen.value = true
}
useOnboardingTariffAction(openConditions, canOpenConditions)
function showConditions(event: MouseEvent): void {
  if (event.currentTarget instanceof HTMLElement) openConditions(event.currentTarget)
}
async function goToTariffs(warning?: NonNullable<typeof discardWarning.value>): Promise<void> {
  if (
    !canCompare.value ||
    busy.value ||
    comparing.value ||
    (warning && warning.run !== step.token())
  )
    return
  comparing.value = true
  try {
    const result = await router.push({ name: 'onboarding-plan', query: { from: 'locations' } })
    if (result || !warning || router.currentRoute.value.name !== 'onboarding-plan') return
    step.discardWeeks(warning.weeks, warning.run)
    if (warning.run === step.token() && step.retainedCreate.value === warning.point)
      step.retainedCreate.value = undefined
    discardWarning.value = null
  } finally {
    comparing.value = false
  }
}
async function offerComparison(event?: MouseEvent): Promise<void> {
  if (!canCompare.value || busy.value || comparing.value) return
  if (event?.currentTarget instanceof HTMLElement) tariffInvoker.value = event.currentTarget
  conditionsOpen.value = false
  const run = step.token()
  if (!(await step.reconcileUnknownWeeks()) || disposed || run !== step.token()) return
  const weeks = step.editedWeeks.value
  const point = step.retainedCreate.value
  if (weeks.length || point) discardWarning.value = { run, weeks, point }
  else await goToTariffs()
}

onBeforeRouteLeave((to) => {
  if (busy.value) return false
  if (
    !comparing.value &&
    to.name === 'onboarding-plan' &&
    to.query.from === 'locations' &&
    (step.editedWeeks.value.length || step.retainedCreate.value)
  ) {
    const invoker = document.activeElement
    if (invoker instanceof HTMLElement && invoker !== document.body) tariffInvoker.value = invoker
    void offerComparison()
    return false
  }
  return true
})

function selectLocation(id: string): void {
  step.select(id)
}
function updateDays(days: DayDraft[]): void {
  if (selected.value) step.updateDays(selected.value.id, days)
}

const selectedErrors = computed(() => (selected.value ? draftErrors(selected.value.days) : {}))
const selectedInvalid = computed(() => !!selected.value && !isDraftValid(selected.value))
const longSelectedName = computed(() => (selected.value?.name.length ?? 0) > 40)
const selectedLocation = computed(() =>
  locations.data.value?.find((point) => point.id === selected.value?.id),
)
const placeholderWeek = defaultWeek()

/** Сообщение о неудачной записи выбранной точки или команде шага. */
const notice = computed<{
  tone: 'danger' | 'info'
  title: string
  text: string
  action?: string
  busy?: boolean
} | null>(() => {
  const draft = selected.value
  if (draft && draft.baseline === null && draft.write === 'pending')
    return {
      tone: 'info',
      title: 'Сохраняем график точки…',
      text: 'Точка создана. Сохраняем стандартную неделю 10:00–19:00.',
      busy: true,
    }
  if (draft && draft.baseline === null) {
    if (draft.write === 'idle')
      return {
        tone: 'info',
        title: 'График точки ещё не сохранён',
        text: 'Стандартная неделя предзаполнена. Сохраните её или измените часы.',
        action: 'Сохранить график',
      }
    return {
      tone: 'danger',
      title: 'Не удалось сохранить график точки',
      text:
        draft.write === 'unknown'
          ? 'Не удалось проверить, сохранился ли график. Точка создана, часы остаются на экране.'
          : 'Точка создана, часы остаются на экране. Повторите сохранение графика.',
      action: 'Повторить сохранение',
    }
  }
  const failure = step.failure.value
  if (failure?.kind === 'diverged') {
    const name = drafts.value.find((item) => item.id === failure.locationId)?.name
    return {
      tone: 'danger',
      title: 'График на сервере отличается от сохранённого',
      text: `После сохранения у точки «${name ?? ''}» на сервере оказались другие часы. Ваши часы остаются на экране — проверьте их и сохраните снова.`,
    }
  }
  if (draft && ['rejected', 'unknown', 'diverged'].includes(draft.write))
    return {
      tone: 'danger',
      title: 'Не удалось сохранить графики',
      text: 'Введённые часы остаются на экране. Попробуйте ещё раз.',
    }
  if (failure?.kind === 'read')
    return {
      tone: 'danger',
      title: 'Не удалось проверить сохранение графиков',
      text: 'Введённые часы остаются на экране. Попробуйте ещё раз.',
    }
  if (failure?.kind === 'incomplete')
    return {
      tone: 'danger',
      title: 'Сохранение графиков не подтвердилось',
      text: 'Проверьте часы точек и повторите сохранение.',
    }
  return null
})
const retryVisible = computed(
  () =>
    step.failure.value?.kind === 'read' ||
    step.failure.value?.kind === 'incomplete' ||
    step.failure.value?.kind === 'diverged' ||
    drafts.value.some(
      (draft) =>
        draft.baseline !== null && ['rejected', 'unknown', 'diverged'].includes(draft.write),
    ),
)

/** Подсказка над кнопкой шага: телефон и desktop/планшет могут называть причину по-разному. */
const hint = computed<{ desktop: string; phone?: string }>(() => {
  if (loading.value) return { desktop: 'Загружаем точки и графики…' }
  if (step.busy.value === 'init') return { desktop: 'Сохраняем график точки…' }
  const reason = step.blockReason.value
  if (!reason) return { desktop: 'Далее: Услуги' }
  const desktop = blockReasonText(reason, 'desktop')
  const phone = blockReasonText(reason, 'phone')
  return phone === desktop ? { desktop } : { desktop, phone }
})
/** Шаг готов к сохранению, если не считать открытого окна точки. */
const readyBesidesDialog = computed(
  () =>
    !loading.value &&
    !busy.value &&
    hasLocationAccess.value &&
    session.tenantId !== null &&
    drafts.value.length > 0 &&
    step.blockReason.value === null,
)
const canContinue = computed(() => readyBesidesDialog.value && !dialog.value.open)
/**
 * Серый вид недоступной кнопки — по причине самого шага. Открытое окно его не меняет:
 * без точек кнопка под окном серая, у готового шага — обычная (Figma 02/06/07).
 */
const continueGrey = computed(() => !readyBesidesDialog.value && step.busy.value === null)
/** Готовый шаг под открытым окном: кнопка недоступна, но не бледнеет (Figma 06). */
const continueBehindDialog = computed(() => readyBesidesDialog.value && dialog.value.open)

async function continueToServices(): Promise<void> {
  if (!canContinue.value) return
  const run = step.token()
  const saved = await step.saveAll()
  if (disposed || run !== step.token()) return
  if (!saved) {
    if (drafts.value.some((draft) => needsTariffRefresh(draft.error))) refreshRequired.value = true
    return
  }
  const fresh = await navigation?.refresh()
  if (disposed || run !== step.token()) return
  if (navigation && (!fresh || !isOnboardingStepDone(fresh.status, 'LOCATION'))) return
  await router.push({ name: 'onboarding-services' })
}

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'
</script>

<template>
  <div class="location-step flex flex-1 flex-col">
    <form class="flex flex-1 flex-col" @submit.prevent="continueToServices">
      <UiPageIntro
        class="onboarding-intro"
        wide
        title="Точка и график"
        title-mobile="Точка и график"
        :description="
          drafts.length
            ? 'Выберите точку, чтобы настроить её рабочие дни и часы.'
            : 'Добавьте первую точку, чтобы настроить её график.'
        "
        :description-mobile="
          drafts.length
            ? 'Выберите точку, чтобы настроить её рабочие дни и часы.'
            : 'Добавьте первую точку, чтобы настроить её график.'
        "
      />

      <section
        v-if="step.retainedCreate.value && !conflictHidden"
        class="conflict-card mb-4 rounded-[24px] bg-paper p-4"
        aria-labelledby="location-conflict-title"
      >
        <h2
          id="location-conflict-title"
          ref="conflictTitle"
          tabindex="-1"
          class="text-lg font-semibold text-ink"
        >
          Точка «{{ step.retainedCreate.value.name }}» не добавлена
        </h2>
        <p class="mt-2 text-base text-ink">Достигнут лимит точек выбранного тарифа.</p>
        <p class="mt-2 text-base text-ink">Ваш ввод сохранён в форме.</p>
        <div class="mt-3 flex flex-wrap gap-2 max-md:flex-col">
          <UiButton variant="secondary" :disabled="locked" @click="openRetainedPoint"
            >К введённым данным</UiButton
          >
          <UiButton variant="secondary" @click="showPointList">К списку точек</UiButton>
        </div>
      </section>
      <UiErrorState
        v-if="loadFailed"
        :error="locations.error.value"
        title="Не удалось загрузить точки"
        @retry="locations.refetch()"
      />
      <div v-else class="location-workspace rounded-[24px] bg-paper p-4">
        <div
          v-if="createdPoint && drafts.some((draft) => draft.id === createdPoint?.id)"
          class="mb-4 flex items-start gap-3 rounded-[24px] bg-success-pale p-4 text-ink"
          role="status"
          data-testid="location-created"
        >
          <UiIcon name="check" class="size-5 shrink-0" />
          <div class="min-w-0 break-words">
            <p class="text-lg font-semibold">Точка «{{ createdPoint.name }}» добавлена</p>
            <p v-if="drafts.find((draft) => draft.id === createdPoint?.id)?.baseline">
              График заполнен. Рабочие часы можно изменить.
            </p>
          </div>
        </div>
        <div class="location-columns">
          <section
            aria-labelledby="points-title"
            class="location-points min-w-0"
            :class="saving ? 'md:opacity-55' : ''"
            :aria-busy="saving || undefined"
          >
            <div class="flex min-h-9 flex-wrap items-center justify-between gap-x-2">
              <h2
                id="points-title"
                ref="pointsTitle"
                tabindex="-1"
                class="text-[23px] leading-7 font-semibold text-ink md:text-xl"
              >
                Точки
              </h2>
              <div
                class="flex items-center gap-2 text-[13px] leading-5 font-semibold text-secondary"
              >
                <button
                  v-if="assignment"
                  type="button"
                  class="min-h-8 text-link hover:underline md:hidden"
                  :class="focusRing"
                  :aria-label="`Условия тарифа ${tariffLabel(assignment.tariffId)}`"
                  :disabled="!canOpenConditions"
                  @click="showConditions"
                >
                  {{ tariffLabel(assignment.tariffId) }}
                </button>
                <span
                  v-if="currentTariff"
                  class="shrink-0 rounded-full bg-canvas px-2"
                  data-testid="location-quota"
                >
                  {{ currentTariff.locationUsed }} из {{ currentTariff.locationLimit ?? '—'
                  }}<span class="sr-only"> точек</span>
                </span>
                <button
                  v-if="upgrade"
                  type="button"
                  class="quota-action flex min-h-8 items-center text-link disabled:opacity-45"
                  :class="focusRing"
                  :disabled="locked || quotaUnknown || !canOpenConditions"
                  :aria-label="`Условия тарифа ${upgrade}`"
                  @click="showConditions"
                >
                  <span class="rounded-full bg-action-pale px-2">+ {{ upgrade }}</span>
                </button>
                <button
                  type="button"
                  :class="[
                    'flex min-h-8 w-10 shrink-0 items-center justify-center rounded-button text-link disabled:opacity-40',
                    upgrade ? 'sr-only' : '',
                    focusRing,
                  ]"
                  aria-label="Добавить точку"
                  :title="quotaReason"
                  data-testid="add-location"
                  :disabled="locked || quotaFull || quotaUnknown"
                  @click="openCreate"
                >
                  <UiGlyph name="plus" class="size-4" />
                </button>
              </div>
            </div>
            <p v-if="loading" class="py-3 text-secondary" role="status" aria-label="Загрузка точек">
              Загружаем точки…
            </p>
            <p v-else-if="drafts.length === 0" class="pt-3 text-secondary">Точек пока нет</p>
            <div v-else role="group" aria-label="Выбор графика">
              <ul class="schedule-selector" role="list">
                <li
                  v-for="draft in drafts"
                  :key="draft.id"
                  class="schedule-item"
                  :class="{
                    'schedule-item-selected': draft.id === selected?.id,
                    'schedule-item-invalid': !isDraftValid(draft),
                  }"
                >
                  <div class="flex min-w-0 items-stretch">
                    <button
                      type="button"
                      data-testid="location-card"
                      class="schedule-choice flex min-w-0 flex-1 items-center gap-2 rounded-control text-left text-ink"
                      :class="focusRing"
                      :aria-pressed="draft.id === selected?.id"
                      :aria-describedby="`location-status-${draft.id}`"
                      :title="draft.name"
                      :disabled="busy"
                      @click="selectLocation(draft.id)"
                    >
                      <span class="schedule-name">{{ draft.name }}</span>
                      <span
                        v-if="draft.id !== selected?.id && !isDraftValid(draft)"
                        class="flex min-w-4 shrink-0 items-center justify-center rounded-full bg-danger-ink text-[11px] font-bold text-white"
                        title="График заполнен неверно. Покажите график, чтобы исправить ошибку."
                        aria-hidden="true"
                        >!</span
                      >
                      <span :id="`location-status-${draft.id}`" class="sr-only">
                        {{ isDraftValid(draft) ? 'График заполнен' : 'График заполнен неверно' }}
                      </span>
                    </button>
                    <button
                      type="button"
                      class="flex size-[42px] shrink-0 items-center justify-center rounded-control text-link disabled:opacity-45"
                      :class="focusRing"
                      :aria-label="`Изменить точку «${draft.name}»`"
                      :disabled="locked"
                      @click="openEdit(draft.id, $event)"
                    >
                      <UiGlyph name="pencil" class="size-[18px]" /><span class="sr-only"
                        >Изменить «{{ draft.name }}»</span
                      >
                    </button>
                  </div>
                  <div v-if="draft.id === selected?.id && selectedLocation" class="max-md:hidden">
                    <details class="threshold-details">
                      <summary
                        class="rounded-control bg-canvas px-2 py-2 text-center text-xs font-medium text-link"
                      >
                        Пороги ожидания
                      </summary>
                      <dl class="mt-2 space-y-1 text-xs text-secondary">
                        <div class="flex justify-between gap-2">
                          <dt>Нет ответа</dt>
                          <dd>{{ selectedLocation.responseThresholdMinutes }} мин</dd>
                        </div>
                        <div class="flex justify-between gap-2">
                          <dt>Следующий шаг</dt>
                          <dd>{{ selectedLocation.agreementThresholdMinutes }} мин</dd>
                        </div>
                      </dl>
                    </details>
                    <p class="mt-2 flex items-center gap-1 text-xs text-secondary">
                      <UiGlyph name="point-active" class="size-2 text-success-ink" />Активна
                    </p>
                  </div>
                </li>
              </ul>
            </div>
            <p v-if="quotaFull" class="sr-only" role="status">
              {{ upgrade === 'Pro' ? 'Для третьей точки нужен Pro' : 'Достигнут лимит точек.' }}
            </p>
            <p v-else-if="tariff.isError.value" class="text-sm text-danger-ink" role="alert">
              Не удалось проверить лимит точек.
              <button type="button" class="min-h-11 text-link underline" @click="tariff.refetch()">
                Повторить
              </button>
            </p>
            <UiButton
              v-if="step.retainedCreate.value && conflictHidden"
              variant="ghost"
              size="sm"
              class="mt-2"
              :disabled="locked"
              @click="openRetainedPoint"
            >
              К введённым данным
            </UiButton>
          </section>
          <section
            aria-labelledby="hours-title"
            class="hours-panel"
            :aria-busy="loading || step.busy.value !== null || undefined"
            :class="['min-w-0', saving ? 'opacity-60' : '']"
          >
            <div class="hours-heading flex flex-col gap-2 md:gap-1.5">
              <div class="flex items-baseline justify-between gap-2 md:gap-4">
                <h2
                  id="hours-title"
                  class="min-w-0 truncate text-lg leading-6 font-semibold text-ink md:text-[21px] md:leading-7"
                  :title="selected?.name"
                >
                  <template v-if="selected">
                    <span class="md:hidden">График · {{ selected.name }}</span>
                    <span class="max-md:hidden">
                      {{ longSelectedName ? 'График точки' : `График точки «${selected.name}»` }}
                    </span>
                  </template>
                  <template v-else>График работы</template>
                </h2>
                <p
                  v-if="selected"
                  class="shrink-0 text-[15px] leading-[22px] text-secondary md:text-base"
                >
                  {{ timeZoneLabel(selected.timezone).replace(' · ', ' (') }})
                </p>
              </div>
              <p
                v-if="longSelectedName"
                class="break-words text-[15px] leading-[22px] text-secondary max-md:hidden"
              >
                {{ selected?.name }}
              </p>
              <p v-if="selectedInvalid" id="location-select-status" class="sr-only">
                График заполнен неверно
              </p>
              <p v-if="loading" class="text-sm leading-5 text-secondary">
                Загружаем точки и графики…
              </p>
              <div
                v-else-if="!selected"
                class="mt-2 rounded-[16px] bg-action-pale p-4"
                role="status"
              >
                <p class="text-base leading-[22px] font-medium text-ink">Сначала добавьте точку</p>
                <p class="mt-1 text-sm leading-5 text-secondary">
                  После добавления точки здесь появится её недельный график.
                </p>
              </div>
              <div
                v-else-if="notice"
                :class="[
                  'rounded-control border p-3',
                  notice.tone === 'danger'
                    ? 'border-danger-ink bg-danger-pale'
                    : 'border-[#b6cff2] bg-[#eaf3ff]',
                ]"
                :role="notice.tone === 'danger' ? 'alert' : 'status'"
              >
                <p
                  :class="[
                    'flex items-center gap-2 text-base leading-[22px] font-medium',
                    notice.tone === 'danger' ? 'text-danger-ink' : 'text-ink',
                  ]"
                >
                  <UiSpinner v-if="notice.busy" class="size-4 text-brand" />
                  {{ notice.title }}
                </p>
                <p class="mt-1 text-sm leading-5 text-secondary">{{ notice.text }}</p>
                <UiButton
                  v-if="notice.action"
                  variant="secondary"
                  size="sm"
                  class="mt-3"
                  :disabled="busy || !isDraftValid(selected)"
                  @click="retryWeek(selected.id)"
                >
                  {{ notice.action }}
                </UiButton>
              </div>
            </div>
            <V2ScheduleFields
              v-if="selected"
              :key="selected.id"
              class="mt-4 md:mt-1.5"
              :days="selected.days"
              :errors="selectedErrors"
              :disabled="busy"
              :id-prefix="`location-${selected.id}`"
              @update:days="updateDays"
            />
            <V2ScheduleFields
              v-else-if="loading"
              class="mt-4 max-md:hidden md:mt-1.5"
              :days="placeholderWeek"
              :errors="{}"
              placeholder
              blank
              id-prefix="location-none"
            />
          </section>
        </div>
      </div>

      <div
        class="onboarding-actions mt-8 flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-6"
      >
        <p
          id="location-step-hint"
          class="text-sm leading-5 text-secondary"
          :class="!loading && !step.blockReason.value && !notice ? 'max-md:sr-only' : ''"
          aria-live="polite"
        >
          <template v-if="hint.phone">
            <span class="md:hidden" data-hint="phone">{{ hint.phone }}</span>
            <span class="max-md:hidden" data-hint="desktop">{{ hint.desktop }}</span>
          </template>
          <template v-else>{{ hint.desktop }}</template>
        </p>
        <div class="flex w-full items-center justify-between gap-3 md:w-auto md:gap-4">
          <UiButton
            variant="secondary"
            class="w-[100px] shrink-0 max-md:hidden"
            :disabled="busy"
            @click="offerComparison($event)"
          >
            Назад
          </UiButton>
          <UiButton
            class="min-w-0 flex-1 max-[360px]:whitespace-normal md:w-[290px] md:flex-none"
            :class="
              continueGrey
                ? 'bg-line! text-muted! opacity-100!'
                : continueBehindDialog
                  ? 'opacity-100!'
                  : ''
            "
            :disabled="!canContinue"
            :loading="step.busy.value !== null"
            aria-describedby="location-step-hint"
            data-testid="location-continue"
            type="submit"
          >
            <template v-if="step.busy.value !== null">
              <span aria-hidden="true">Сохраняем…</span
              ><span class="sr-only">Сохранить и продолжить</span>
            </template>
            <template v-else-if="retryVisible">Повторить сохранение</template>
            <template v-else
              >Сохранить и продолжить<span class="flex size-5 items-center justify-center"
                ><img :src="continueArrow" alt="" width="13.6" height="11.6" /></span
            ></template>
          </UiButton>
        </div>
      </div>
    </form>
    <LocationFormDialog
      v-model:open="dialog.open"
      context="onboarding"
      :return-focus="returnDialogFocus"
      :tenant-id="tenantId"
      :command-context="commandContext"
      :retained-preview="retainedPreview"
      :retained-values="dialog.location ? undefined : step.retainedCreate.value"
      :retained-description="`${occupiedQuota ?? 'Лимит точек достигнут.'} Ваш ввод сохранён.`"
      :location="dialog.location"
      :default-timezone="organization.data.value?.defaultTimezone ?? 'Europe/Moscow'"
      @show-list="showPointList"
      @saved="onDialogSaved"
      @failed="onDialogFailed"
      @busy="dialogBusy = $event"
    />
    <TariffConditions
      :open="conditionsOpen"
      :invoker="tariffInvoker"
      :catalog="catalog.data.value ?? { items: [] }"
      :assignment="assignment ?? null"
      :organization-name="organization.data.value?.name ?? ''"
      :free-access="currentTariff?.freeAccess"
      onboarding
      :can-compare="canCompare"
      @close="conditionsOpen = false"
      @compare="offerComparison()"
    />
    <UiSheetDialog
      v-model:open="warningOpen"
      vnext
      onboarding-location
      outlined-close
      :outlined-close-size="44"
      tablet-as-desktop
      title="Вернуться без сохранения?"
      :return-focus="returnToTariffInvoker"
      initial-focus="[data-stay]"
      :dismissible="!comparing"
    >
      <p class="text-base leading-[22px] text-ink">При возврате сбросятся:</p>
      <ul class="mt-2 list-disc pl-5 text-base leading-[22px] text-ink">
        <li v-for="week in discardWarning?.weeks" :key="week.id">
          Несохранённые изменения графика точки «{{ week.name }}».
        </li>
        <li v-if="discardWarning?.point">
          Введённые данные новой точки «{{ discardWarning.point.name }}».
        </li>
      </ul>
      <p class="mt-3 text-base leading-[22px] text-secondary">
        Сохранённые точки и графики останутся.
      </p>
      <template #footer>
        <UiButton variant="ghost" data-stay :disabled="comparing" @click="warningOpen = false"
          >Остаться</UiButton
        >
        <UiButton
          v-if="discardWarning"
          variant="danger"
          class="bg-danger-ink!"
          :loading="comparing"
          @click="goToTariffs(discardWarning)"
          >Сбросить и вернуться</UiButton
        >
      </template>
    </UiSheetDialog>
  </div>
</template>

<style scoped>
.location-step {
  width: 100%;
  max-width: 840px;
  margin-inline: auto;
}
.onboarding-intro {
  gap: 6px;
  margin-bottom: 12px;
}
.schedule-selector {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  margin-inline: -16px;
  padding: 0 16px 4px;
  scroll-padding-inline: 16px;
}
.schedule-item {
  flex: none;
  border: 1px solid var(--color-line);
  border-radius: 12px;
  padding-inline-start: 9px;
}
.schedule-name {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.schedule-choice {
  font-size: 14px;
  font-weight: 600;
  outline-offset: -2px;
}
.schedule-item-selected {
  border-color: transparent;
  background: var(--color-action-pale);
}
.schedule-item-selected .schedule-choice {
  color: var(--color-link);
}
.schedule-item-invalid {
  border-color: var(--color-danger-ink);
}
.hours-panel {
  padding-top: 9px;
  border-top: 1px solid var(--color-line);
}
.location-points > div:first-child {
  margin-bottom: 12px;
}
.location-points {
  padding-bottom: 5px;
}
.threshold-details > summary {
  cursor: pointer;
}
@media (min-width: 768px) {
  .location-step {
    max-width: 770px;
  }
  .onboarding-intro {
    margin-bottom: 32px;
  }
  .location-columns {
    display: grid;
    grid-template-columns: 224px minmax(0, 1fr);
    gap: 16px;
  }
  .hours-panel {
    padding: 0 0 0 16px;
    border-top: 0;
    border-left: 1px solid var(--color-line);
  }
  .location-points[aria-busy='true'] :disabled {
    opacity: 1;
  }
  .schedule-selector {
    flex-direction: column;
    gap: 0;
    margin: 0;
    padding: 0;
    overflow: visible;
    border-top: 1px solid var(--color-line);
  }
  .schedule-item {
    border: 0;
    border-bottom: 1px solid var(--color-line);
    border-radius: 0;
    padding-inline: 12px;
  }
  .schedule-item-selected {
    border-left: 2px solid var(--color-brand);
    border-bottom: 0;
    background: transparent;
    margin-block: 8px;
  }
  .schedule-item-invalid.schedule-item-selected {
    border-left-color: var(--color-danger-ink);
  }
  .schedule-name {
    white-space: normal;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .schedule-choice {
    font-weight: 400;
  }
  .schedule-item-selected .schedule-choice {
    color: var(--color-ink);
  }
}
@media (min-width: 1024px) {
  .location-step {
    max-width: 840px;
  }
}
</style>
