<script setup lang="ts">
/**
 * Шаг 2 «Точки и графики» (US-M02-04, Figma 927:13052, 12 состояний × 3 размера). Один экран:
 * на desktop/tablet слева карточки точек, справа график выбранной; на телефоне — селектор точки
 * и график ниже. Плюс открывает «Добавить точку», карандаш — «Изменить точку» (окна настроек).
 *
 * Черновики недель принадлежат ID точки и живут в модели страницы (`useLocationStep`): выбор
 * другой точки ничего не сохраняет и не спрашивает. Новая точка создаётся POST и сразу получает
 * PUT стандартной недели 10:00–19:00; после подтверждённого POST повторяется только PUT.
 * «Сохранить и продолжить» проверяет весь список и сохраняет все нужные недели.
 */
import continueArrow from './assets/continue-arrow.svg'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { isUnknownResult } from '@/shared/api'
import { UiButton, UiErrorState, UiGlyph, UiPageIntro, UiSpinner } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { timeZoneLabel, useOrganizationQuery } from '@/entities/organization'
import { defaultWeek, useLocationsQuery, type DayDraft, type Location } from '@/entities/location'
import { LocationFormDialog } from '@/features/manage-locations'
import V2ScheduleFields from './V2ScheduleFields.vue'
import { blockReasonText, draftErrors, isDraftValid, useLocationStep } from '../model/location-step'
import { useOnboardingState } from '../model/state'
import { tariffLabel, useOnboardingTariff } from '../model/tariff'
import { scheduleSummary } from '../model/schedule-summary'

const router = useRouter()
const session = useSessionStore()
const tenantId = computed(() => session.tenantId ?? '')
const organization = useOrganizationQuery(() => session.tenantId)
const locations = useLocationsQuery(() => session.tenantId)
const { current: tariff } = useOnboardingTariff(() => session.tenantId, { catalog: false })
const quotaFull = computed(
  () =>
    tariff.data.value?.locationLimit != null &&
    tariff.data.value.locationUsed >= tariff.data.value.locationLimit,
)
const quotaUnknown = computed(
  () => !tariff.data.value || tariff.isError.value || tariff.isFetching.value,
)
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
let knownBeforeCreate = new Set<string>()
/** Метка контекста при открытии окна: поздний ответ другой организации не применяется. */
let dialogToken = -1
const busy = computed(() => step.busy.value !== null || dialogBusy.value)
onBeforeRouteLeave(() => !busy.value)
/** Команда шага идёт: карточки приглушены целиком (Figma 10 — 0.55 слева, 0.60 справа), поля не сереют. */
const saving = computed(() => step.busy.value !== null)
const locked = computed(() => loading.value || busy.value)

// A quota refetch can temporarily disable the invoker exactly when the sheet closes.
// Keep native command guards, and restore only if focus has not moved elsewhere.
let dialogInvoker: HTMLElement | null = null
const pendingReturn = shallowRef<HTMLElement | null>(null)
function captureInvoker(event?: MouseEvent): void {
  pendingReturn.value = null
  const target = event?.currentTarget ?? document.activeElement
  dialogInvoker = target instanceof HTMLElement ? target : null
}
function returnDialogFocus(): HTMLElement | null {
  const target = dialogInvoker
  if (!target?.isConnected) return null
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
  knownBeforeCreate = new Set(drafts.value.map((draft) => draft.id))
  dialogToken = step.token()
  dialog.value = { open: true, location: null }
}
// Смена организации или пользователя закрывает окно: его форма относится к прежнему контексту.
watch(
  () => `${session.user?.id ?? ''}|${session.tenantId ?? ''}`,
  () => {
    pendingReturn.value = null
    dialogInvoker = null
    dialog.value = { open: false, location: null }
  },
)
function openEdit(id: string, event?: MouseEvent): void {
  if (locked.value) return
  const location = locations.data.value?.find((item) => item.id === id)
  if (!location) return
  captureInvoker(event)
  dialogToken = step.token()
  dialog.value = { open: true, location }
}
function onDialogSaved(location: Location): void {
  if (dialog.value.location) step.applyPatched(location, dialogToken)
  else {
    void step.addCreated(location, dialogToken)
    void tariff.refetch()
  }
}
/** Неизвестный исход POST: сверка списка без повтора; новая точка открывается для повтора PUT. */
async function onDialogFailed(error: unknown): Promise<void> {
  if (!dialog.value.location) void tariff.refetch()
  if (dialog.value.location || !isUnknownResult(error)) return
  const created = await step.reconcileCreate(knownBeforeCreate, dialogToken)
  void tariff.refetch()
  if (created && !disposed) dialog.value = { open: false, location: null }
}

function selectLocation(id: string): void {
  step.select(id)
}
function updateDays(days: DayDraft[]): void {
  if (selected.value) step.updateDays(selected.value.id, days)
}

const selectedErrors = computed(() => (selected.value ? draftErrors(selected.value.days) : {}))
const selectedInvalid = computed(() => !!selected.value && !isDraftValid(selected.value))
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
  const saved = await step.saveAll()
  if (saved && !disposed) await router.push({ name: 'onboarding-services' })
}

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'
</script>

<template>
  <div class="flex flex-col">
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

    <div
      v-if="tariff.data.value"
      class="location-context mb-8 flex flex-wrap items-center justify-center gap-3 text-base text-secondary"
    >
      <span
        >{{ organization.data.value?.name
        }}<template v-if="tariff.data.value.assignment">
          · {{ tariffLabel(tariff.data.value.assignment.tariffId) }}</template
        ></span
      >
      <span
        class="rounded-full bg-canvas px-4 py-1 text-sm font-semibold"
        data-testid="location-quota"
        >{{ tariff.data.value.locationUsed }} из {{ tariff.data.value.locationLimit ?? '—'
        }}<span class="sr-only"> точек</span></span
      >
    </div>
    <UiErrorState
      v-if="loadFailed"
      :error="locations.error.value"
      title="Не удалось загрузить точки"
      @retry="locations.refetch()"
    />
    <div
      v-else
      class="location-workspace flex flex-col gap-4 md:flex-row md:items-stretch lg:gap-4"
    >
      <div class="location-sidebar flex flex-col gap-4 md:w-[232px] md:shrink-0 lg:w-[256px]">
        <section
          aria-labelledby="points-title"
          :class="[
            'location-points flex flex-col gap-[10px] rounded-[24px] bg-paper p-4',
            saving ? 'md:opacity-55' : '',
          ]"
        >
          <div class="location-list-heading flex min-h-7 items-center justify-between gap-3">
            <h2 id="points-title" class="text-[19px] leading-7 font-semibold text-ink">
              {{ drafts.length ? 'Точки студии' : 'Точки' }}
            </h2>
            <button
              type="button"
              :class="[
                'flex size-[46px] shrink-0 items-center justify-center rounded-button bg-brand text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-line disabled:text-muted',
                quotaFull ? 'sr-only' : '',
                focusRing,
              ]"
              aria-label="Добавить точку"
              :title="quotaReason"
              data-testid="add-location"
              :disabled="locked || quotaFull || quotaUnknown"
              @click="openCreate"
            >
              <UiGlyph name="plus" class="size-5" />
            </button>
          </div>

          <div
            v-if="loading"
            class="flex flex-col items-center justify-center gap-2 text-center md:flex-1"
            role="status"
            aria-label="Загрузка точек"
          >
            <p
              class="text-sm leading-5 text-secondary md:text-base md:leading-[22px] md:font-medium md:text-ink"
            >
              Загружаем точки…
            </p>
            <p class="text-sm leading-5 text-secondary max-md:hidden">Пожалуйста, подождите.</p>
          </div>
          <div
            v-else-if="drafts.length === 0"
            class="flex flex-col items-center justify-center gap-2 text-center md:flex-1"
          >
            <p
              class="text-sm leading-5 text-secondary md:text-base md:leading-[22px] md:font-medium md:text-ink"
            >
              Точек пока нет
            </p>
            <p class="max-w-[232px] text-sm leading-5 text-secondary max-md:hidden">
              Добавьте первую точку, чтобы настроить её график работы.
            </p>
          </div>
          <ul v-else class="flex flex-col gap-[10px]" aria-label="Изменение точек">
            <li v-for="draft in drafts" :key="draft.id">
              <UiButton
                variant="secondary"
                class="location-edit-action w-full"
                :aria-label="`Изменить точку «${draft.name}»`"
                :disabled="locked"
                @click="openEdit(draft.id, $event)"
                >Изменить «{{ draft.name }}»</UiButton
              >
            </li>
          </ul>
        </section>
        <div
          v-if="quotaFull"
          class="flex flex-col gap-2 px-4 text-base leading-[22px] text-secondary"
          role="status"
        >
          <p>
            {{
              tariff.data.value?.assignment?.tariffId === 'GROWTH' &&
              tariff.data.value.locationLimit === 2
                ? 'Для третьей точки нужен Pro'
                : 'Достигнут лимит точек выбранного тарифа.'
            }}<span class="sr-only">Достигнут лимит точек.</span>
          </p>
          <UiButton
            variant="secondary"
            class="w-full"
            :disabled="busy"
            @click="router.push({ name: 'onboarding-plan', query: { from: 'locations' } })"
            >Сравнить тарифы</UiButton
          >
        </div>
        <p v-else-if="tariff.isError.value" class="px-4 text-sm text-danger-ink" role="alert">
          Не удалось проверить лимит точек.<button
            type="button"
            class="min-h-11 text-link underline"
            @click="tariff.refetch()"
          >
            Повторить
          </button>
        </p>
      </div>
      <div class="hours-workspace flex min-w-0 flex-1 flex-col gap-3">
        <div
          v-if="drafts.length"
          class="schedule-selector grid grid-cols-1 gap-2 rounded-[24px] bg-paper p-3 md:grid-cols-2"
          role="group"
          aria-label="Выбор графика"
        >
          <button
            v-for="draft in drafts"
            :key="draft.id"
            type="button"
            data-testid="location-card"
            :class="[
              'schedule-choice flex min-h-[70px] min-w-0 flex-col gap-1 rounded-control border px-3 py-2 text-left',
              draft.id === selected?.id ? 'border-brand bg-action-pale' : 'border-line bg-paper',
              focusRing,
            ]"
            :aria-pressed="draft.id === selected?.id"
            :aria-describedby="`location-status-${draft.id}`"
            :disabled="busy"
            @click="selectLocation(draft.id)"
          >
            <span
              class="text-base leading-[22px] font-semibold"
              :class="draft.id === selected?.id ? 'text-link' : 'text-ink'"
              >{{ draft.name }}</span
            >
            <span class="text-[15px] leading-5 font-medium text-secondary"
              ><span class="max-md:hidden">{{
                scheduleSummary(draft.days)
                  .filter((row) => row.hours !== 'Выходной')
                  .map((row) => `${row.days} · ${row.hours}`)
                  .join('; ') || 'График не заполнен'
              }}</span
              ><span class="md:hidden">{{
                scheduleSummary(draft.days)
                  .filter((row) => row.hours !== 'Выходной')
                  .map((row) => `${row.hours} · ${row.days}`)
                  .join('; ') || 'График не заполнен'
              }}</span></span
            >
            <span
              :id="`location-status-${draft.id}`"
              :class="isDraftValid(draft) ? 'sr-only' : 'text-sm text-danger-ink'"
              >{{ isDraftValid(draft) ? 'График заполнен' : 'График заполнен неверно' }}</span
            >
          </button>
        </div>
        <section
          aria-labelledby="hours-title"
          class="hours-panel"
          :aria-busy="loading || step.busy.value !== null || undefined"
          :class="['min-w-0 flex-1 rounded-[24px] bg-paper p-6', saving ? 'opacity-60' : '']"
        >
          <div class="hours-heading flex flex-col gap-2 md:gap-1.5">
            <div class="flex items-baseline justify-between gap-2 md:gap-4">
              <h2
                id="hours-title"
                class="text-lg leading-6 font-semibold break-words text-ink md:text-[21px] md:leading-7"
              >
                {{ selected ? `График · ${selected.name}` : 'График работы' }}
              </h2>
              <p v-if="selected" class="shrink-0 text-base leading-[22px] text-secondary">
                {{ timeZoneLabel(selected.timezone).replace(' · ', ' (') }})
              </p>
            </div>
            <p
              v-if="selectedInvalid"
              id="location-select-status"
              class="text-sm leading-5 text-danger-ink"
            >
              График заполнен неверно
            </p>
            <button
              v-if="step.otherInvalid.value"
              type="button"
              :class="['min-h-11 text-left text-sm font-medium text-danger-ink', focusRing]"
              :disabled="busy"
              @click="selectLocation(step.otherInvalid.value.id)"
            >
              График заполнен неверно: {{ step.otherInvalid.value.name }}
            </button>
            <p v-if="loading" class="text-sm leading-5 text-secondary">
              Загружаем точки и графики…
            </p>
            <div
              v-else-if="!selected"
              class="rounded-control border border-[#b6cff2] bg-[#eaf3ff] p-3"
              role="status"
            >
              <p class="text-base leading-[22px] font-medium text-ink">Сначала добавьте точку</p>
              <p class="mt-1 text-sm leading-5 text-secondary">
                После создания точки график станет доступен.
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
                @click="step.initialize(selected.id)"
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
            v-else
            class="mt-4 md:mt-1.5"
            :days="placeholderWeek"
            :errors="{}"
            placeholder
            :blank="loading"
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
          @click="router.push({ name: 'onboarding-plan', query: { from: 'locations' } })"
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
          @click="continueToServices"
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

    <LocationFormDialog
      v-model:open="dialog.open"
      context="onboarding"
      :return-focus="returnDialogFocus"
      :tenant-id="tenantId"
      :location="dialog.location"
      :default-timezone="organization.data.value?.defaultTimezone ?? 'Europe/Moscow'"
      @saved="onDialogSaved"
      @failed="onDialogFailed"
      @busy="dialogBusy = $event"
    />
  </div>
</template>

<style scoped>
.location-points .location-edit-action {
  height: auto;
  min-height: 46px;
  min-width: 0;
  max-width: 100%;
  padding-block: 8px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.location-sidebar,
.location-points,
.location-points li {
  min-width: 0;
}

@media (max-width: 767px) {
  .location-context {
    justify-content: flex-start;
    margin-bottom: 6px;
  }
  .location-points {
    gap: 8px;
  }
  .location-sidebar {
    gap: 12px;
  }
  .schedule-selector {
    gap: 2px;
    border-radius: 24px 24px 0 0;
    margin-bottom: -12px;
    padding: 18px 20px 22px;
  }
  .schedule-choice {
    min-height: 58px;
    padding-block: 4px;
    gap: 2px;
    border-color: transparent;
    border-radius: 16px;
  }
  .schedule-selector {
    position: relative;
  }
  .schedule-selector::before {
    content: '';
    position: absolute;
    pointer-events: none;
    inset: 12px 16px 16px;
    border: 1px solid var(--color-control-border, var(--color-line));
    border-radius: 12px;
  }
  .hours-workspace {
    gap: 12px;
  }
  .hours-workspace:has(.schedule-selector) .hours-panel {
    border-radius: 0 0 24px 24px;
    padding-top: 6px;
  }
  .location-workspace {
    gap: 16px;
  }
  .hours-panel {
    padding: 16px;
    border-radius: 24px;
    background: var(--color-paper);
  }
  .hours-heading {
    gap: 2px;
    padding-top: 0;
  }
  .hours-heading > div:first-child > h2 {
    font-size: 18px;
    line-height: 24px;
  }
}

.onboarding-intro {
  gap: 8px;
  margin-bottom: 8px;
}
.onboarding-intro :deep(> p) {
  line-height: 24px;
}
@media (max-width: 767px) {
  .onboarding-intro {
    margin-bottom: 8px;
    align-items: stretch;
  }
}
</style>
