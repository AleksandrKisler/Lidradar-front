<script setup lang="ts">
/** Выбор бесплатных условий не даёт согласия на оплату. Серверная revision защищает от перезаписи. */
import arrowIcon from './assets/arrow.svg'
import { vnextCloseIcon as closeIcon } from '@/shared/ui'
import radioChecked from './assets/radio-checked.svg'
import radioUnchecked from './assets/radio-unchecked.svg'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from 'reka-ui'
import { keepTabInside, useDialogReturnFocus } from '@/shared/ui'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { createUuid, plural } from '@/shared/lib'
import { isUnknownResult, type Schema } from '@/shared/api'
import { UiAlert, UiButton, UiErrorState, UiPageIntro, UiSpinner } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import {
  organizationKeys,
  selectOrganizationTariff,
  useOrganizationQuery,
  tariffLabel,
  useOnboardingTariff,
} from '@/entities/organization'
const props = defineProps<{
  initialSelection?: Schema<'TariffId'> | null
  workspace?: boolean
  comparison?: boolean
  continueLabel?: string
  previousSelection?: Schema<'TariffId'> | null
}>()
const emit = defineEmits<{
  complete: []
  cancel: [canContinue: boolean]
  selected: [value: Schema<'TariffId'> | null]
}>()
const helpOpen = ref(false)
const restoreHelpFocus = useDialogReturnFocus(helpOpen)
let helpInvoker: HTMLElement | null = null
function openHelp(event: MouseEvent) {
  helpInvoker = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  helpOpen.value = true
}
function closeHelp(event: Event) {
  if (helpInvoker?.isConnected && !helpInvoker.matches(':disabled')) {
    event.preventDefault()
    helpInvoker.focus()
  } else restoreHelpFocus(event)
}
const refusalOpen = ref(false)
const pageElement = ref<HTMLElement | null>(null)
const session = useSessionStore()
const client = useQueryClient()
const organization = useOrganizationQuery(() => session.tenantId)
const { catalog, current, canContinue } = useOnboardingTariff(() => session.tenantId)
const selected = ref<Schema<'TariffId'> | null>(props.initialSelection ?? null)
const busy = ref(false)
const readChecked = ref(false)
const error = ref<unknown>(null)
const command = defineModel<{ body: Schema<'SelectTariff'>; key: string; accepted?: true } | null>(
  'command',
  {
    default: null,
  },
)
const accepted = computed(() => command.value?.accepted === true)
const uncertain = computed(() => (accepted.value ? null : command.value))
const confirmedCurrent = ref(false)
const binding = () => `${session.user?.id ?? ''}|${session.tenantId ?? ''}|${session.role ?? ''}`
const route = useRoute()
const history = useRouter().options.history
type PendingRead = 'unknown' | 'accepted'
const pendingHistory = history.state.tariffAwaitingRead
const recoveryOnly = ref<PendingRead | null>(
  !command.value && pendingHistory === `${binding()}|accepted`
    ? 'accepted'
    : !command.value && pendingHistory === `${binding()}|unknown`
      ? 'unknown'
      : null,
)
function rememberPending(value: PendingRead | null): void {
  history.replace(route.fullPath, {
    ...history.state,
    tariffAwaitingRead: value ? `${binding()}|${value}` : null,
  })
}
let epoch = 0
let refusalEpoch = 0
onBeforeUnmount(() => {
  epoch++
})
onBeforeRouteLeave(() => !busy.value)
watch(
  binding,
  () => {
    epoch++
    selected.value = null
    command.value = null
    error.value = null
    busy.value = false
    previousOffer.value = null
    conditionsChanged.value = false
    helpOpen.value = false
    readChecked.value = false
    refusalOpen.value = false
    confirmedCurrent.value = false
    recoveryOnly.value = null
  },
  { flush: 'sync' },
)
watch(
  () => current.data.value?.assignment,
  (assignment) => {
    if (!selected.value && assignment) selected.value = assignment.tariffId
  },
  { immediate: true },
)
watch(selected, (value) => {
  emit('selected', value)
})
const plan = computed(
  () => catalog.data.value?.items.find((item) => item.id === selected.value) ?? null,
)
const displayedTerms = computed(() => {
  if (plan.value) return plan.value.termsVersion
  const versions = new Set(catalog.data.value?.items.map((item) => item.termsVersion) ?? [])
  return versions.size === 1 ? [...versions][0] : null
})
const retained = computed(() =>
  Boolean(
    (props.comparison || props.workspace) &&
    current.data.value?.assignment &&
    selected.value === current.data.value.assignment.tariffId &&
    !conditionsChanged.value &&
    !uncertain.value,
  ),
)
const declinedOffer = computed(() =>
  catalog.data.value?.items.find(
    (item) =>
      item.id === props.previousSelection && item.id !== current.data.value?.assignment?.tariffId,
  ),
)
const writing = computed(() => busy.value && !command.value)
function viewGrowth() {
  selected.value = 'GROWTH'
  refusalOpen.value = false
}
function cancel() {
  if (command.value) return
  emit('cancel', canContinue.value)
}
watch(
  command,
  (command) => {
    if (command) {
      selected.value = command.body.tariffId
      readChecked.value = false
      confirmedCurrent.value = false
    }
  },
  { immediate: true },
)
const previousOffer = ref<Schema<'TariffPlan'> | null>(null)
const conditionsChanged = ref(false)
const blockers = computed(() => {
  const usage = current.data.value
  const item = plan.value
  if (!usage || !item) return []
  return [
    { label: 'Точки', used: usage.locationUsed, limit: item.locationLimit },
    { label: 'Подключения', used: usage.sourceUsed, limit: item.sourceLimit },
    { label: 'Места команды', used: usage.seatUsed, limit: item.seatLimit },
  ].filter(({ used, limit }) => used > limit)
})
const allowed = computed(() => session.can('organization.manage'))
const loading = computed(() => catalog.isPending.value || current.isPending.value)
const failed = computed(() => catalog.isError.value || current.isError.value)
// Presentation of an incompatible change; the active assignment remains usable.
const blockedChange = computed(() =>
  Boolean(
    allowed.value &&
    !loading.value &&
    !failed.value &&
    !busy.value &&
    !uncertain.value &&
    !conditionsChanged.value &&
    !retained.value &&
    current.data.value?.assignment &&
    plan.value &&
    selected.value !== current.data.value.assignment.tariffId &&
    blockers.value.length,
  ),
)
const refusalEligible = computed(
  () =>
    allowed.value &&
    !loading.value &&
    !failed.value &&
    !busy.value &&
    !uncertain.value &&
    current.data.value?.required === true &&
    !current.data.value.assignment &&
    selected.value === 'START' &&
    blockers.value.length > 0,
)
watch(
  refusalEligible,
  (value) => {
    refusalOpen.value = value
    if (value) refusalEpoch = epoch
  },
  { immediate: true },
)
const refusal = computed(() => refusalOpen.value && refusalEligible.value)
async function restoreRefusalFocus(event: Event) {
  event.preventDefault()
  const openedAt = refusalEpoch
  await nextTick()
  if (openedAt !== epoch || !pageElement.value?.isConnected) return
  const target = pageElement.value.querySelector<HTMLInputElement>(
    `input[name="tariff"][value="${selected.value}"]`,
  )
  if (target && !target.disabled) target.focus()
}

const termsLabel = (value: string) => {
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return date ? `Условия от ${date[3]}.${date[2]}.${date[1]}` : `Условия: ${value}`
}
const price = (value: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value / 100)
async function retry(): Promise<void> {
  await Promise.all([catalog.refetch(), current.refetch()])
}
async function complete(run: number): Promise<void> {
  if (run !== epoch) return
  if (session.tenantId)
    await client.invalidateQueries({ queryKey: organizationKeys.onboarding(session.tenantId) })
  busy.value = false
  if (run === epoch) emit('complete')
}
async function readAccepted(run: number): Promise<void> {
  const result = await current.refetch()
  if (run !== epoch) return
  if (result.isError) {
    error.value = result.error
    return
  }
  command.value = null
  rememberPending(null)
  await complete(run)
}
async function retryAcceptedRead(): Promise<void> {
  if (!accepted.value || busy.value) return
  const run = epoch
  busy.value = true
  error.value = null
  try {
    await readAccepted(run)
  } finally {
    if (run === epoch) busy.value = false
  }
}
function matchesAssignment(
  assignment: Schema<'OrganizationTariff'>['assignment'] | undefined,
  body: Schema<'SelectTariff'>,
): boolean {
  return (
    assignment?.tariffId === body.tariffId &&
    assignment.termsVersion === body.termsVersion &&
    assignment.revision > body.expectedRevision
  )
}
async function completeFromRead(run: number): Promise<void> {
  command.value = null
  rememberPending(null)
  await complete(run)
}
async function reconcile(): Promise<void> {
  const pending = uncertain.value
  if (!pending || busy.value) return
  const run = epoch
  busy.value = true
  error.value = null
  readChecked.value = false
  confirmedCurrent.value = false
  try {
    const result = await current.refetch()
    if (run !== epoch) return
    if (result.isError) throw result.error
    confirmedCurrent.value = matchesAssignment(result.data?.assignment, pending.body)
    // В мастере для перехода дальше достаточно актуального назначения.
    // На сравнении из аккаунта совпадение не подтверждает исходную команду.
    if (!props.workspace && confirmedCurrent.value) {
      await completeFromRead(run)
      return
    }
    readChecked.value = true
  } catch (failure) {
    if (run === epoch) error.value = failure
  } finally {
    if (run === epoch) busy.value = false
  }
}
function continueWithCurrent(): void {
  if (!uncertain.value || !confirmedCurrent.value || !canContinue.value || busy.value) return
  void completeFromRead(epoch)
}
async function replay(): Promise<void> {
  const pending = uncertain.value
  const tenant = session.tenantId
  if (!allowed.value || !pending || busy.value || !tenant) return
  const run = epoch
  busy.value = true
  error.value = null
  try {
    if (!props.workspace) {
      const result = await current.refetch()
      if (run !== epoch) return
      if (result.isError) throw result.error
      if (matchesAssignment(result.data?.assignment, pending.body)) {
        await completeFromRead(run)
        return
      }
    }
    await selectOrganizationTariff(tenant, pending.body, pending.key)
    if (run !== epoch) return
    command.value = { ...pending, accepted: true }
    rememberPending('accepted')
    await readAccepted(run)
  } catch (failure) {
    if (run === epoch) error.value = failure
  } finally {
    if (run === epoch) busy.value = false
  }
}
async function confirm(): Promise<void> {
  if (
    !allowed.value ||
    busy.value ||
    command.value ||
    conditionsChanged.value ||
    blockers.value.length ||
    !plan.value ||
    !current.data.value ||
    !session.tenantId
  )
    return
  const run = epoch
  const tenant = session.tenantId
  const body: Schema<'SelectTariff'> = {
    tariffId: plan.value.id,
    termsVersion: plan.value.termsVersion,
    expectedRevision: current.data.value.assignment?.revision ?? 0,
  }
  const key = createUuid()
  let submitted = false
  busy.value = true
  error.value = null
  try {
    const shown = { ...plan.value }
    const refreshed = await Promise.all([catalog.refetch(), current.refetch()])
    if (run !== epoch) return
    if (refreshed.some((item) => item.isError)) throw refreshed.find((item) => item.isError)?.error
    const latest = catalog.data.value?.items.find((item) => item.id === shown.id)
    if (JSON.stringify(latest) !== JSON.stringify(shown)) {
      previousOffer.value = shown
      conditionsChanged.value = true
      return
    }
    if (blockers.value.length) return
    submitted = true
    rememberPending('unknown')
    await selectOrganizationTariff(tenant, body, key)
    if (run !== epoch) return
    command.value = { body, key, accepted: true }
    rememberPending('accepted')
    await readAccepted(run)
  } catch (failure) {
    if (run !== epoch) return
    error.value = failure
    if (accepted.value) return
    if (submitted && isUnknownResult(failure)) command.value = { body, key }
    else if (submitted) {
      rememberPending(null)
      const shown = plan.value ? { ...plan.value } : null
      await Promise.all([current.refetch(), catalog.refetch()])
      if (run === epoch && shown && JSON.stringify(shown) !== JSON.stringify(plan.value)) {
        previousOffer.value = shown
        conditionsChanged.value = true
      }
    }
  } finally {
    if (run === epoch) busy.value = false
  }
}
</script>

<template>
  <div ref="pageElement" class="plan-page" :class="workspace ? 'workspace-tariff' : ''">
    <DialogRoot v-if="refusal" :open="refusal">
      <DialogContent
        class="fixed inset-0 z-30 overflow-y-auto bg-canvas px-4 py-8 md:px-8 md:pt-[62px]"
        @escape-key-down.prevent
        @interact-outside.prevent
        @keydown.capture="keepTabInside"
        @close-auto-focus="restoreRefusalFocus"
      >
        <div class="mx-auto w-full max-w-[1168px]">
          <p class="mb-8 text-xl font-semibold">LidRadar · {{ organization.data.value?.name }}</p>
          <section
            class="rounded-[14px] border border-line bg-paper p-6 md:p-8"
            data-testid="tariff-refusal"
          >
            <DialogTitle as="h1" class="text-[28px] font-semibold md:text-[38px]"
              >Start пока не подходит</DialogTitle
            >
            <DialogDescription class="mt-5 text-xl text-secondary">
              {{ organization.data.value?.name }} · Тариф ещё не назначен
            </DialogDescription>
            <p v-for="item in blockers" :key="item.label" class="mt-4 text-xl text-secondary">
              {{ item.label }}: занято {{ item.used }}, на Start доступно {{ item.limit }}.
            </p>
            <p class="mt-4 text-xl text-secondary">
              Используется {{ current.data.value?.locationUsed }} точка из
              {{ plan?.locationLimit }}.
            </p>
            <div class="mt-5 flex flex-wrap gap-3">
              <UiButton @click="refusalOpen = false">Назад к сравнению</UiButton>
              <UiButton variant="secondary" @click="viewGrowth">Посмотреть Growth</UiButton>
            </div>
          </section>
        </div>
      </DialogContent></DialogRoot
    >
    <template v-else>
      <UiPageIntro
        class="tariff-intro"
        :title="comparison ? 'Сравнить тарифы' : 'Выберите тариф'"
        description=""
      />
      <template v-if="accepted">
        <UiErrorState
          v-if="error"
          :error="error"
          title="Тариф сохранён. Не удалось прочитать назначение"
          data-testid="tariff-accepted-read-error"
          @retry="retryAcceptedRead"
        />
        <div v-else-if="busy" role="status" class="flex justify-center py-16">
          <UiSpinner label="Проверяем назначение" />
        </div>
        <UiButton v-else @click="retryAcceptedRead">Проверить назначение</UiButton>
      </template>
      <template v-else-if="recoveryOnly">
        <UiAlert
          class="mb-4"
          tone="warning"
          :title="
            recoveryOnly === 'accepted'
              ? 'Тариф сохранён'
              : 'Результат предыдущей команды неизвестен'
          "
        >
          <template v-if="current.isPending.value || current.isFetching.value">
            Проверяем назначение…
          </template>
          <template v-else-if="current.isError.value"> Не удалось прочитать назначение. </template>
          <template v-else-if="current.data.value?.assignment">
            Действующий тариф — {{ tariffLabel(current.data.value.assignment.tariffId) }}.
          </template>
          <template v-else>Тариф ещё не назначен.</template>
        </UiAlert>
        <div class="flex flex-wrap justify-end gap-3">
          <UiButton variant="secondary" @click="cancel">Назад</UiButton>
          <UiButton
            v-if="current.isError.value"
            :loading="current.isFetching.value"
            @click="current.refetch()"
            >Проверить назначение</UiButton
          >
          <UiButton
            v-else-if="canContinue && !current.isFetching.value"
            @click="emit('complete')"
            >{{ continueLabel ?? 'К точке и графику' }}</UiButton
          >
        </div>
      </template>
      <div v-else-if="loading" role="status" class="flex justify-center py-16">
        <UiSpinner label="Загрузка тарифов" />
      </div>
      <UiErrorState
        v-else-if="failed"
        :error="catalog.error.value ?? current.error.value"
        title="Не удалось загрузить тарифы"
        @retry="retry"
      />
      <template v-else>
        <UiAlert v-if="!allowed" tone="info" title="Выбор тарифа доступен владельцу" class="mb-4"
          >Попросите владельца выбрать условия и повторите проверку.<UiButton
            variant="secondary"
            class="mt-3"
            @click="retry"
            >Проверить ещё раз</UiButton
          ></UiAlert
        >
        <p v-if="workspace && current.data.value?.assignment" class="mb-4 text-base text-secondary">
          {{ organization.data.value?.name }} · Действует
          {{ tariffLabel(current.data.value.assignment.tariffId) }} ·
          {{ termsLabel(current.data.value.assignment.termsVersion) }}
        </p>
        <div class="mb-3 flex items-center justify-between md:hidden">
          <span>В закрытой бете</span
          ><span class="text-[28px] leading-[34px] font-semibold"
            >0 ₽
            <span class="align-top rounded-full bg-success px-1.5 text-xs text-white"
              >BETA</span
            ></span
          >
        </div>
        <fieldset
          :disabled="!allowed || busy || uncertain !== null || conditionsChanged"
          class="grid gap-2 md:grid-cols-3 md:gap-3"
        >
          <legend class="sr-only">Тариф организации</legend>
          <label
            v-for="item in catalog.data.value?.items ?? []"
            :key="item.id"
            :class="[
              'tariff-card relative cursor-pointer rounded-[24px] border-2 bg-paper/50 p-6 shadow-md',
              selected === item.id ? 'border-brand' : 'border-white',
            ]"
          >
            <input
              v-model="selected"
              type="radio"
              name="tariff"
              :value="item.id"
              class="peer absolute top-7 right-6 size-5 opacity-0 max-md:top-1/2 max-md:right-auto max-md:left-3 max-md:-translate-y-1/2"
              :aria-label="tariffLabel(item.id)"
            />
            <img
              :src="selected === item.id ? radioChecked : radioUnchecked"
              alt=""
              width="20"
              height="20"
              class="pointer-events-none absolute top-7 right-6 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-brand max-md:top-1/2 max-md:right-auto max-md:left-3 max-md:-translate-y-1/2"
            />
            <div class="flex flex-col gap-4 max-md:hidden">
              <span class="text-xl leading-[26px] font-semibold">{{ tariffLabel(item.id) }}</span>
              <span class="flex flex-col gap-1"
                ><span class="text-base font-medium">В закрытой бете</span
                ><span class="flex items-start gap-2"
                  ><span class="text-[44px] leading-[54px] font-semibold">0 ₽</span
                  ><span
                    class="mt-1 rounded-full bg-success px-1.5 text-xs font-semibold text-white"
                    >BETA</span
                  ></span
                ></span
              >
              <span class="flex flex-col gap-2 border-t border-line pt-4 text-base"
                ><span class="font-semibold"
                  >{{ item.sourceLimit }} {{ item.sourceLimit < 5 ? 'слота' : 'слотов' }} Telegram и
                  VK</span
                ><span
                  >{{ item.messageThreshold.toLocaleString('ru-RU') }} сообщений в месяц</span
                ></span
              >
            </div>
            <div class="md:hidden">
              <span class="flex items-center justify-between gap-2"
                ><span class="text-xl leading-[26px] font-semibold">{{
                  tariffLabel(item.id)
                }}</span></span
              >
              <p class="mt-1 text-base leading-[22px] text-secondary">
                {{ item.sourceLimit }} слота ·
                {{ item.messageThreshold.toLocaleString('ru-RU') }} сообщений в месяц
              </p>
            </div>
          </label>
        </fieldset>
        <UiAlert
          v-if="conditionsChanged"
          tone="warning"
          title="Предложение обновилось"
          class="mt-3"
          data-testid="tariff-offer-warning"
        >
          До подтверждения новых условий
          {{
            current.data.value?.assignment
              ? `продолжает действовать ${tariffLabel(current.data.value.assignment.tariffId)}.`
              : 'тариф ещё не назначен.'
          }}
          <UiButton variant="secondary" class="mt-3" @click="conditionsChanged = false"
            >Я проверил новые условия</UiButton
          >
        </UiAlert>
        <UiAlert tone="info" title="Срок бесплатного доступа" class="mt-6 max-md:mt-3"
          >Бета длится по 31 марта 2027 года. Доступ останется бесплатным по 14 апреля
          включительно.</UiAlert
        >
        <section
          class="mt-3 rounded-2xl border border-line bg-paper px-6 py-5 max-md:px-4 max-md:py-3"
          aria-live="polite"
          data-testid="tariff-state-panel"
        >
          <div class="flex flex-col gap-0 md:flex-row md:flex-wrap md:justify-between md:gap-2">
            <h2 class="text-xl font-semibold">
              {{
                uncertain
                  ? 'Результат пока неизвестен'
                  : writing && plan
                    ? `Сохраняем ${tariffLabel(plan.id)}`
                    : conditionsChanged && plan
                      ? `Условия ${tariffLabel(plan.id)} изменились`
                      : retained && plan
                        ? `${tariffLabel(plan.id)} на прежних условиях`
                        : plan
                          ? `Вы выбрали ${tariffLabel(plan.id)}`
                          : 'Тариф пока не выбран'
              }}
            </h2>
            <p
              v-if="displayedTerms"
              class="text-[15px] leading-[22px] font-semibold text-[#46546c]"
            >
              {{
                retained && current.data.value?.assignment
                  ? declinedOffer
                    ? `Предложение ${tariffLabel(declinedOffer.id)} ${termsLabel(declinedOffer.termsVersion).replace(/^Условия /, '')}`
                    : termsLabel(current.data.value.assignment.termsVersion)
                  : termsLabel(displayedTerms)
              }}
            </p>
          </div>
          <p v-if="uncertain" class="mt-2 text-base">
            Ответ на подтверждение {{ tariffLabel(uncertain.body.tariffId) }} не получен. Проверьте,
            какой тариф действует сейчас. Новый запрос на смену при проверке не отправляется.
          </p>
          <p v-else-if="writing" class="mt-2 text-base">
            Запрос отправлен. Дождитесь результата. Повторное подтверждение не требуется.
          </p>
          <p v-else-if="retained" class="mt-2 text-base">
            Новые условия{{ declinedOffer ? ` ${tariffLabel(declinedOffer.id)}` : '' }} не приняты.
            {{
              current.data.value?.locationUsed === 0
                ? 'Точек пока нет'
                : `Используется точек: ${current.data.value?.locationUsed}`
            }},
            {{
              current.data.value?.locationLimit === 1
                ? 'доступна одна'
                : `доступно ${current.data.value?.locationLimit ?? '—'}`
            }}. Данные, расход и текущий период сохранены.
          </p>
          <template v-else-if="conditionsChanged">
            <p class="mt-2 text-base">
              До подтверждения
              {{
                current.data.value?.assignment
                  ? 'действует прежнее назначение.'
                  : 'тариф ещё не назначен.'
              }}
            </p>
            <p v-if="previousOffer" class="mt-2">
              Было: {{ termsLabel(previousOffer.termsVersion) }},
              {{ previousOffer.locationLimit }} точек, {{ previousOffer.sourceLimit }} подключений,
              {{ previousOffer.seatLimit }} мест,
              {{ price(previousOffer.monthlyPriceMinor) }} ₽/мес.
            </p>
            <p v-if="plan" class="mt-2">
              Стало: {{ termsLabel(plan.termsVersion) }}, {{ plan.locationLimit }} точек,
              {{ plan.sourceLimit }} подключений, {{ plan.seatLimit }} мест,
              {{ price(plan.monthlyPriceMinor) }} ₽/мес.
            </p>
          </template>
          <div v-else-if="blockedChange && plan" class="mt-2 text-base" role="alert">
            <p v-for="(item, index) in blockers" :key="item.label">
              <template v-if="item.label === 'Точки'">
                В организации {{ item.used }} {{ plural(item.used, 'точка', 'точки', 'точек') }}, на
                {{ tariffLabel(plan.id) }} {{ item.limit === 1 ? 'доступна' : 'доступно' }}
                {{ item.limit }}. Для перехода сначала освободите
                {{
                  item.used - item.limit === 1
                    ? 'одну точку'
                    : `${item.used - item.limit} ${plural(item.used - item.limit, 'точку', 'точки', 'точек')}`
                }}.
              </template>
              <template v-else>
                {{ item.label }}: занято {{ item.used }}, на {{ tariffLabel(plan.id) }} доступно
                {{ item.limit }}.
              </template>
              <template v-if="index === blockers.length - 1">
                Объём сообщений переходу не мешает.</template
              >
            </p>
            <p class="sr-only">Действующее назначение и данные компании сохранены.</p>
          </div>
          <p v-else-if="!plan" class="mt-2 text-base">
            Выберите тариф, затем подтвердите его. В закрытой бете доступ по любому тарифу стоит 0
            ₽.
          </p>
          <p v-else class="mt-2 text-base">
            Можно использовать до {{ plan.locationLimit }} точек. С 15 апреля для доступа
            потребуется подписка. Данные компании сохранятся.
            <template v-if="plan"
              >Оплата {{ price(plan.monthlyPriceMinor) }} ₽ в месяц — только с вашего отдельного
              согласия.</template
            >
          </p>
        </section>
        <div v-if="!busy && !uncertain && !retained" class="mt-3 flex justify-end">
          <UiButton variant="secondary" class="max-md:w-full" @click="openHelp"
            >Подробнее о тарифах</UiButton
          >
        </div>
        <UiAlert
          v-if="blockers.length && !blockedChange"
          tone="warning"
          title="Выбранный тариф не подходит"
          class="mt-4"
          ><p v-for="item in blockers" :key="item.label">
            {{ item.label }}: {{ item.used }} из {{ item.limit }}.
          </p>
          <p class="mt-2">
            Выберите совместимый тариф.
            {{
              current.data.value?.assignment
                ? 'Действующее назначение и данные компании сохранены.'
                : 'Тариф ещё не назначен. Данные компании сохранены.'
            }}
          </p></UiAlert
        >
        <p v-if="uncertain && readChecked" class="mt-3 text-sm">
          <template v-if="confirmedCurrent">
            Сейчас действует {{ tariffLabel(uncertain.body.tariffId) }}. Ответ на исходную команду
            не получен.
          </template>
          <template v-else>Назначение не подтвердилось. Можно повторить ту же команду.</template>
          <UiButton variant="secondary" :loading="busy" :disabled="!allowed" @click="replay">
            Повторить подтверждение
          </UiButton>
          <UiButton v-if="confirmedCurrent" :disabled="busy" @click="continueWithCurrent">
            {{ continueLabel ?? 'К точке и графику' }}
          </UiButton>
        </p>
        <UiErrorState
          v-if="error && !uncertain"
          :error="error"
          title="Не удалось подтвердить тариф"
          class="mt-4"
          @retry="confirm"
        />
        <UiAlert
          v-if="error && uncertain"
          class="mt-4"
          tone="warning"
          title="Не удалось завершить сверку"
        >
          Проверьте назначение ещё раз.
        </UiAlert>
      </template>
      <div
        v-if="!accepted && !recoveryOnly"
        class="onboarding-actions flex flex-wrap items-center justify-between gap-3"
        :class="workspace ? 'mt-6 md:mt-8 lg:mt-[62px]' : ''"
      >
        <p class="text-sm text-secondary max-md:hidden">
          {{
            comparison
              ? `${organization.data.value?.name ?? 'Организация'} · Точки`
              : workspace || busy || uncertain
                ? organization.data.value?.name
                : 'Далее: Точка и график'
          }}
        </p>
        <div class="flex flex-1 justify-end gap-3">
          <UiButton
            v-if="!busy && !uncertain"
            class="tariff-cancel"
            :class="comparison ? 'md:w-[92px] md:px-0!' : ''"
            variant="secondary"
            :disabled="busy || uncertain !== null"
            @click="cancel"
            >{{ workspace || comparison ? 'Отмена' : 'Назад' }}</UiButton
          >
          <UiButton v-if="uncertain" :loading="busy" :disabled="!allowed" @click="reconcile"
            >Проверить назначение</UiButton
          >
          <UiButton
            v-else-if="retained"
            :disabled="!canContinue || loading || failed || busy"
            @click="emit('complete')"
            >{{ continueLabel ?? 'К точке и графику'
            }}<span class="flex size-5 items-center justify-center"
              ><img :src="arrowIcon" alt="" width="13.6" height="11.6" /></span
          ></UiButton>
          <UiButton
            v-else
            class="tariff-confirm"
            :class="blockedChange ? 'no-plan-confirm md:px-3!' : !plan ? 'no-plan-confirm' : ''"
            :disabled="
              !allowed ||
              !plan ||
              loading ||
              failed ||
              uncertain !== null ||
              conditionsChanged ||
              blockers.length > 0
            "
            :loading="busy"
            @click="confirm"
            >{{
              writing
                ? 'Сохраняем…'
                : blockedChange
                  ? 'Переход недоступен'
                  : plan
                    ? `Подтвердить ${tariffLabel(plan.id)}`
                    : 'Подтвердить тариф'
            }}<span
              v-if="plan && !busy && !blockedChange"
              class="flex size-5 items-center justify-center"
              ><img :src="arrowIcon" alt="" width="13.6" height="11.6" /></span
          ></UiButton>
        </div>
      </div>
      <DialogRoot v-model:open="helpOpen">
        <DialogPortal>
          <DialogOverlay class="fixed inset-0 z-40 bg-[#202b3e]/32" />
          <DialogContent
            class="tariff-help vnext fixed top-1/2 left-1/2 z-50 flex -translate-x-1/2 -translate-y-1/2 flex-col rounded-[24px] bg-paper"
            @close-auto-focus="closeHelp"
            @keydown.capture="keepTabInside"
          >
            <header class="flex shrink-0 items-center justify-between gap-3">
              <DialogTitle class="font-semibold">Условия тарифов</DialogTitle>
              <DialogClose
                class="flex size-11 shrink-0 items-center justify-center rounded-full border border-[#748298]"
                aria-label="Закрыть окно"
                ><img :src="closeIcon" alt=""
              /></DialogClose>
            </header>
            <DialogDescription class="sr-only"
              >Условия и ресурсы тарифов организации</DialogDescription
            >
            <div class="tariff-help-body min-h-0 flex-1 overflow-y-auto">
              <p class="text-[#556176]">
                {{ organization.data.value?.name
                }}<template v-if="displayedTerms"> · {{ termsLabel(displayedTerms) }}</template>
              </p>
              <section v-if="plan" class="rounded-xl bg-info-pale px-4 py-3">
                <h2 class="text-lg font-semibold">Вы выбрали {{ tariffLabel(plan.id) }}</h2>
                <p class="mt-1">
                  {{
                    current.data.value?.assignment
                      ? `Сейчас действует ${tariffLabel(current.data.value.assignment.tariffId)}. Изменения вступят в силу после подтверждения.`
                      : 'Тариф ещё не назначен. Подтвердите выбор на шаге 2.'
                  }}
                </p>
              </section>
              <section>
                <h2 class="font-semibold">В закрытой бете — 0 ₽</h2>
                <p class="mt-1">
                  Будущие цены указаны за организацию в месяц. Платная подписка подключается только
                  с отдельного согласия владельца.
                </p>
              </section>
              <section class="flex flex-col gap-2.5">
                <div v-for="item in catalog.data.value?.items ?? []" :key="item.id">
                  <h2 class="font-semibold">
                    {{ tariffLabel(item.id) }} · {{ price(item.monthlyPriceMinor) }} ₽/мес.
                  </h2>
                  <p>
                    {{ item.locationLimit }} {{ item.locationLimit === 1 ? 'точка' : 'точки' }} ·
                    {{ item.seatLimit }} мест · {{ item.sourceLimit }} подключения
                  </p>
                  <p class="text-[#556176]">
                    <template v-if="typeof item.conversationThreshold === 'number'"
                      >{{ item.conversationThreshold.toLocaleString('ru-RU') }} диалогов ·</template
                    >
                    {{ item.messageThreshold.toLocaleString('ru-RU') }} сообщений в месяц
                  </p>
                </div>
              </section>
              <section>
                <h2 class="font-semibold">Как считаются ресурсы</h2>
                <p class="mt-1">
                  Места включают действующие приглашения. Telegram и VK используют общий лимит: одна
                  связь Telegram и одна VK занимают два подключения.
                </p>
                <p class="mt-1">
                  Объёмы диалогов и сообщений — контрольные. При превышении или статусе «Данных пока
                  нет» переписки и обработка рисков продолжаются.
                </p>
              </section>
              <section>
                <h2 class="font-semibold">Во всех тарифах</h2>
                <p class="mt-1">
                  Радар и AI-анализ переписок после подключения источника, рекомендации, учёт
                  подтверждённых оплат клиентов и аналитика.
                </p>
                <p class="mt-1">
                  Личные уведомления в Telegram не занимают место среди подключённых источников.
                </p>
              </section>
            </div>
            <footer class="flex shrink-0 justify-end">
              <UiButton variant="secondary" class="border-[#748298]!" @click="helpOpen = false"
                >Закрыть</UiButton
              >
            </footer>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>
    </template>
  </div>
</template>

<style scoped>
.tariff-confirm :deep(svg) {
  order: 1;
  width: 20px;
  height: 20px;
}
.tariff-help {
  width: min(640px, calc(100vw - 32px));
  height: min(900px, calc(100dvh - 64px));
}
.tariff-help > header {
  padding: 24px 32px 20px;
}
.tariff-help > header > h2 {
  font-size: 24px;
  line-height: 30px;
}
.tariff-help-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 0 32px;
  font-size: 15px;
  line-height: 22px;
}
.tariff-help > footer > button {
  min-width: 138px;
}
.tariff-help > footer {
  padding: 24px 32px 28px;
}
@media (min-width: 768px) and (max-width: 1023px) {
  .tariff-help {
    height: min(948px, calc(100dvh - 64px));
  }
}
@media (max-width: 767px) {
  .tariff-help {
    height: min(690px, calc(100dvh - 32px));
  }
  .tariff-help > header {
    padding: 10px 20px 12px;
  }
  .tariff-help > header > h2 {
    font-size: 22px;
  }
  .tariff-help-body {
    padding-inline: 20px;
  }
  .tariff-help > footer {
    padding: 20px 20px 32px;
  }
  .tariff-help > footer > button {
    width: 100%;
  }
}

.no-plan-confirm:disabled {
  background: var(--color-canvas);
  color: var(--color-ink);
  opacity: 1;
}
.tariff-intro {
  gap: 0;
  margin-bottom: 24px;
}
.tariff-intro :deep(p) {
  display: none;
}
.tariff-card {
  box-shadow: 0 8px 24px rgb(60 88 125 / 10%);
}

@media (min-width: 768px) and (max-width: 1023px) {
  .tariff-card {
    padding-left: 12px;
    padding-right: 12px;
  }
  .tariff-card > img,
  .tariff-card > input {
    right: 12px;
  }
}
@media (min-width: 768px) {
  .tariff-card {
    min-height: 258px;
  }
}
@media (max-width: 767px) {
  .tariff-intro {
    align-items: stretch;
    margin-bottom: 16px;
  }
  .plan-page :deep([data-testid='page-intro-title']) {
    text-align: left;
  }
}
@media (max-width: 767px) {
  .plan-page :deep([data-testid='page-intro-title'] + p) {
    display: none;
  }
  .tariff-card {
    padding: 8px 12px 8px 44px;
    min-height: 72px;
    border-radius: 18px;
  }
  .plan-page:not(.workspace-tariff) .onboarding-actions :deep(.tariff-cancel) {
    display: none;
  }
  .onboarding-actions :deep(button:last-child) {
    width: 100%;
  }
}
</style>
