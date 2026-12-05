<script setup lang="ts">
/** Выбор бесплатных условий не даёт согласия на оплату. Серверная revision защищает от перезаписи. */
import arrowIcon from './assets/arrow.svg'
import radioChecked from './assets/radio-checked.svg'
import radioUnchecked from './assets/radio-unchecked.svg'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { DialogRoot, DialogContent, DialogTitle, DialogDescription } from 'reka-ui'
import { keepTabInside } from '@/shared/ui'
import TariffConditions, { freeAccessCopy, price, termsLabel } from './TariffConditions.vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { createUuid, parseInstant, plural } from '@/shared/lib'
import { isApiError, isUnknownResult, type Schema } from '@/shared/api'
import { UiAlert, UiButton, UiErrorState, UiPageIntro, UiSpinner } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import {
  onboardingTariffKeys,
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
  continueLabel?: string | undefined
  previousSelection?: Schema<'TariffId'> | null
  comparisonSource?: string | undefined
  refreshStatus?: ((options?: { inlineError?: boolean }) => Promise<unknown>) | undefined
  tariffGate?: 'required' | 'inconsistent' | null
  continuing?: boolean
  checkFirstSelection?:
    | ((
        assignment: Schema<'TariffAssignment'>,
        prepareNavigation?: (path: string) => void,
      ) => Promise<{ tariff: Schema<'OrganizationTariff'>; matched: boolean }>)
    | undefined
}>()
const emit = defineEmits<{
  complete: []
  cancel: [canContinue: boolean]
  selected: [value: Schema<'TariffId'> | null]
}>()
const helpOpen = ref(false)
const helpInvoker = ref<HTMLElement | null>(null)
function openHelp(event: MouseEvent) {
  helpInvoker.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  helpOpen.value = true
}
const refusalOpen = ref(false)
const writeIssued = ref(false)
const pageElement = ref<HTMLElement | null>(null)
const session = useSessionStore()
const client = useQueryClient()
const organization = useOrganizationQuery(() => session.tenantId)
const { catalog, current, canContinue } = useOnboardingTariff(() => session.tenantId)
const selected = ref<Schema<'TariffId'> | null>(props.initialSelection ?? null)
const busy = ref(false)
const readChecked = ref(false)
const replayBlocked = ref(false)
const error = ref<unknown>(null)
const checkAfterFailure = ref(false)
type TariffCommand = {
  body: Schema<'SelectTariff'>
  key: string
  accepted?: true
  firstAssignment?: Schema<'TariffAssignment'>
}
const command = defineModel<TariffCommand | null>('command', { default: null })
const accepted = computed(() => command.value?.accepted === true)
const uncertain = computed(() => (accepted.value ? null : command.value))
const confirmedCurrent = ref(false)
const reviewingCurrentOffer = ref(false)
const completed = ref<{ assignment: Schema<'TariffAssignment'>; matched: boolean } | null>(null)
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
const recovering = computed(
  () => recoveryOnly.value !== null || (props.tariffGate === 'inconsistent' && !command.value),
)
function rememberPending(value: PendingRead | null): void {
  history.replace(route.fullPath, {
    ...history.state,
    tariffAwaitingRead: value ? `${binding()}|${value}` : null,
  })
}
let epoch = 0
let refusalEpoch = 0
let confirmedDeparture: string | undefined
onBeforeUnmount(() => {
  epoch++
})
onBeforeRouteLeave((to) => !busy.value || to.fullPath === confirmedDeparture)
onBeforeRouteUpdate(() => !busy.value)
watch(
  [binding, () => session.can('organization.manage')],
  () => {
    epoch++
    selected.value = null
    command.value = null
    error.value = null
    busy.value = false
    writeIssued.value = false
    checkAfterFailure.value = false
    confirmedDeparture = undefined
    previousOffer.value = null
    conditionsChanged.value = false
    helpOpen.value = false
    readChecked.value = false
    replayBlocked.value = false
    refusalOpen.value = false
    confirmedCurrent.value = false
    completed.value = null
    reviewingCurrentOffer.value = false
    helpInvoker.value = null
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
  reviewingCurrentOffer.value = false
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
    current.data.value?.assignment &&
    selected.value === current.data.value.assignment.tariffId &&
    !conditionsChanged.value &&
    !reviewingCurrentOffer.value &&
    !uncertain.value,
  ),
)
const canReviewCurrentOffer = computed(
  () =>
    !props.workspace &&
    retained.value &&
    plan.value?.termsVersion !== current.data.value?.assignment?.termsVersion,
)
function reviewCurrentOffer(): void {
  if (!canReviewCurrentOffer.value) return
  reviewingCurrentOffer.value = true
  conditionsChanged.value = true
}
const declinedOffer = computed(() =>
  catalog.data.value?.items.find(
    (item) =>
      item.id === props.previousSelection && item.id !== current.data.value?.assignment?.tariffId,
  ),
)
const writing = computed(
  () =>
    busy.value && (!command.value || (!props.workspace && (writeIssued.value || accepted.value))),
)
const freeAccess = computed(() => current.data.value?.freeAccess)
const freeNow = computed(() => freeAccess.value?.status === 'KNOWN' && !freeAccess.value.expired)
const onboardingFreeAccess = computed(() => {
  const free = freeAccess.value
  const details = current.data.value?.freeAccessDetails
  const fallback = { copy: freeAccessCopy(free), activeBeta: false }
  if (props.workspace) return fallback
  if (
    free?.status === 'UNKNOWN' &&
    details?.kind === 'FIRST_TARIFF_TRIAL' &&
    details.state === 'PENDING_FIRST_SELECTION'
  ) {
    return {
      copy: 'Пять недель с первого успешно сохранённого выбора тарифа.',
      activeBeta: false,
    }
  }
  if (free?.status !== 'KNOWN' || free.expired || details?.kind !== 'CLOSED_BETA') return fallback

  const betaEndsAt = parseInstant(details.betaEndsAt)
  const freeEndsAt = parseInstant(free.endsAt)
  if (!betaEndsAt || !freeEndsAt) return fallback
  try {
    const formatter = new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: free.timeZone,
    })
    // Серверные границы задают первый момент за пределами периода.
    const lastDay = (end: Date) => formatter.format(end.getTime() - 1).replace(/\sг\./, '')
    const participation = details.betaEnded ? 'участвовала' : 'участвует'
    return {
      copy: `Компания ${participation} в закрытой бете по ${lastDay(betaEndsAt)} включительно. Бесплатный доступ по ${lastDay(freeEndsAt)} включительно (${free.timeZone}).`,
      activeBeta: !details.betaEnded,
    }
  } catch {
    return fallback
  }
})
const freePriceLabel = computed(() =>
  onboardingFreeAccess.value.activeBeta ? 'В закрытой бете' : 'Бесплатный доступ',
)
const activeAssignment = computed(() => current.data.value?.assignment)
const firstSelection = computed(
  () =>
    Boolean(props.checkFirstSelection) &&
    !props.comparison &&
    current.data.value?.required === true &&
    !activeAssignment.value,
)
const checkedUnchanged = computed(() => !props.workspace && !!uncertain.value && readChecked.value)
const canReplay = computed(() => {
  if (props.workspace) return true
  const body = uncertain.value?.body
  return Boolean(
    body &&
    !replayBlocked.value &&
    !catalog.isError.value &&
    (activeAssignment.value?.revision ?? 0) === body.expectedRevision &&
    plan.value?.termsVersion === body.termsVersion &&
    !blockers.value.length,
  )
})
const heading = computed(() => {
  if (writing.value && plan.value) return `Сохраняем ${tariffLabel(plan.value.id)}`
  if (checkedUnchanged.value || (completed.value && !completed.value.matched)) {
    const current = activeAssignment.value
    if (!current) return 'Тариф пока не назначен'
    const name = tariffLabel(current.tariffId)
    return current.revision === uncertain.value?.body.expectedRevision
      ? `${name} на прежних условиях`
      : `Действует ${name}`
  }
  if (uncertain.value) return 'Результат пока неизвестен'
  if (completed.value) return `Назначен ${tariffLabel(completed.value.assignment.tariffId)}`
  if (conditionsChanged.value && plan.value)
    return `Условия ${tariffLabel(plan.value.id)} изменились`
  if (retained.value && plan.value) return `${tariffLabel(plan.value.id)} на прежних условиях`
  return plan.value ? `Вы выбрали ${tariffLabel(plan.value.id)}` : 'Тариф пока не выбран'
})
function viewGrowth() {
  selected.value = 'GROWTH'
  refusalOpen.value = false
}
function cancel() {
  if (command.value || props.continuing) return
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

async function retry(): Promise<void> {
  await Promise.all([catalog.refetch(), current.refetch()])
}
async function retryRecoveryRead(): Promise<void> {
  if (!allowed.value || busy.value) return
  const run = epoch
  busy.value = true
  error.value = null
  try {
    await Promise.all([current.refetch(), props.refreshStatus?.({ inlineError: true })])
  } catch (failure) {
    if (run === epoch) error.value = failure
  } finally {
    if (run === epoch) busy.value = false
  }
}
async function complete(run: number): Promise<void> {
  if (run !== epoch || props.continuing || !allowed.value) return
  if (session.tenantId)
    await client.invalidateQueries({ queryKey: organizationKeys.onboarding(session.tenantId) })
  busy.value = false
  if (run === epoch) emit('complete')
}
async function readAccepted(run: number, pending: TariffCommand, advance = false): Promise<void> {
  const { body, firstAssignment } = pending
  if (firstAssignment && props.checkFirstSelection) {
    const tenant = session.tenantId
    if (
      !tenant ||
      (advance &&
        (firstAssignment.tenantId !== tenant || !matchesAssignment(firstAssignment, body)))
    )
      throw new Error('Ответ сервера не подтверждает выбранный тариф')

    try {
      const { tariff, matched } = await props.checkFirstSelection(
        firstAssignment,
        advance
          ? (path) => {
              if (run !== epoch) throw new Error('Контекст выбора изменился')
              confirmedDeparture = path
              command.value = null
              rememberPending(null)
            }
          : undefined,
      )
      if (run !== epoch || advance) return
      client.setQueryData(onboardingTariffKeys.current(tenant), tariff)
      await completeFromRead(run, tariff.assignment, body, matched)
    } catch (failure) {
      if (run === epoch) {
        if (!command.value) {
          command.value = pending
          rememberPending('accepted')
        }
        error.value = failure
      }
    } finally {
      if (run === epoch) confirmedDeparture = undefined
    }
    return
  }

  const result = await current.refetch()
  if (run !== epoch) return
  if (result.isError) {
    error.value = result.error
    return
  }
  const assignment = result.data?.assignment
  if (!props.workspace && !assignment) {
    error.value = new Error('Не получено действующее назначение')
    return
  }
  await completeFromRead(run, assignment, body)
}
async function retryAcceptedRead(): Promise<void> {
  const pending = command.value
  if (!pending?.accepted || busy.value || !allowed.value) return
  const run = epoch
  busy.value = true
  error.value = null
  try {
    await readAccepted(run, pending)
  } catch (failure) {
    if (run === epoch) error.value = failure
  } finally {
    if (run === epoch) busy.value = false
  }
}
async function checkFailedSelection(): Promise<void> {
  if (!allowed.value || busy.value || !checkAfterFailure.value) return
  const run = epoch
  busy.value = true
  try {
    const [result, offers] = await Promise.all([current.refetch(), catalog.refetch()])
    if (run !== epoch) return
    if (result.isError || offers.isError) {
      error.value = result.error ?? offers.error
      return
    }
    const shown = previousOffer.value
    conditionsChanged.value = Boolean(shown && JSON.stringify(shown) !== JSON.stringify(plan.value))
    if (result.data?.assignment) selected.value = result.data.assignment.tariffId
    checkAfterFailure.value = false
    error.value = null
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
async function completeFromRead(
  run: number,
  assignment: Schema<'TariffAssignment'> | null | undefined,
  body: Schema<'SelectTariff'>,
  matched = matchesAssignment(assignment, body),
): Promise<void> {
  command.value = null
  rememberPending(null)
  if (!props.workspace && assignment) {
    selected.value = assignment.tariffId
    completed.value = { assignment, matched }
  } else {
    await complete(run)
  }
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
      await completeFromRead(run, result.data?.assignment, pending.body)
      return
    }
    readChecked.value = true
  } catch (failure) {
    if (run === epoch) error.value = failure
  } finally {
    if (run === epoch) busy.value = false
  }
}
function reconsider(): void {
  if (!checkedUnchanged.value || canReplay.value || activeAssignment.value || busy.value) return
  command.value = null
  rememberPending(null)
  readChecked.value = false
  replayBlocked.value = false
  conditionsChanged.value = true
}
function continueWithCurrent(): void {
  if (
    !uncertain.value ||
    !(props.workspace ? confirmedCurrent.value : readChecked.value && activeAssignment.value) ||
    !canContinue.value ||
    busy.value
  )
    return
  const run = epoch
  if (!props.workspace && activeAssignment.value) {
    void completeFromRead(run, activeAssignment.value, uncertain.value.body).then(() =>
      complete(run),
    )
  } else {
    command.value = null
    rememberPending(null)
    void complete(run)
  }
}
async function replay(): Promise<void> {
  const pending = uncertain.value
  const tenant = session.tenantId
  if (
    !allowed.value ||
    !pending ||
    busy.value ||
    !tenant ||
    (!props.workspace && (!readChecked.value || !canReplay.value))
  )
    return
  const run = epoch
  busy.value = true
  error.value = null
  try {
    if (!props.workspace) {
      const result = await current.refetch()
      if (run !== epoch) return
      if (result.isError) throw result.error
      if (matchesAssignment(result.data?.assignment, pending.body)) {
        await completeFromRead(run, result.data?.assignment, pending.body)
        return
      }
      const offers = await catalog.refetch()
      if (run !== epoch) return
      if (offers.isError) throw offers.error
      if (!canReplay.value) return
    }
    writeIssued.value = true
    await selectOrganizationTariff(tenant, pending.body, pending.key)
    if (run !== epoch) return
    command.value = { ...pending, accepted: true }
    rememberPending('accepted')
    await readAccepted(run, { ...pending, accepted: true })
  } catch (failure) {
    if (run === epoch) {
      error.value = failure
      if (!props.workspace && isApiError(failure) && !isUnknownResult(failure)) {
        replayBlocked.value = true
        if (failure.code === 'TARIFF_SELECTION_REQUIRED') await props.refreshStatus?.()
      }
    }
  } finally {
    if (run === epoch) {
      busy.value = false
      writeIssued.value = false
    }
  }
}
async function confirm(): Promise<void> {
  if (
    !allowed.value ||
    busy.value ||
    command.value ||
    completed.value ||
    checkAfterFailure.value ||
    conditionsChanged.value ||
    blockers.value.length ||
    !plan.value ||
    !current.data.value ||
    !session.tenantId
  )
    return
  const run = epoch
  const tenant = session.tenantId
  const advance = firstSelection.value
  const body: Schema<'SelectTariff'> = {
    tariffId: plan.value.id,
    termsVersion: plan.value.termsVersion,
    expectedRevision: current.data.value.assignment?.revision ?? 0,
  }
  const key = createUuid()
  let submitted = false
  busy.value = true
  error.value = null
  const shown = { ...plan.value }
  try {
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
    writeIssued.value = true
    const firstAssignment = await selectOrganizationTariff(tenant, body, key)
    if (run !== epoch) return
    const pending: TariffCommand = {
      body,
      key,
      accepted: true,
      ...(advance ? { firstAssignment } : {}),
    }
    command.value = pending
    rememberPending('accepted')
    await readAccepted(run, pending, advance)
  } catch (failure) {
    if (run !== epoch) return
    error.value = failure
    if (accepted.value) return
    if (advance && !(submitted && isUnknownResult(failure))) {
      checkAfterFailure.value = true
      previousOffer.value = shown
      if (submitted) rememberPending(null)
      return
    }
    if (isApiError(failure) && failure.code === 'TARIFF_SELECTION_REQUIRED')
      await props.refreshStatus?.()
    if (run !== epoch) return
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
    if (run === epoch) {
      busy.value = false
      writeIssued.value = false
    }
  }
}
</script>

<template>
  <component
    :is="workspace ? 'div' : 'form'"
    ref="pageElement"
    class="plan-page"
    :class="{ 'workspace-tariff': workspace, 'onboarding-tariff': !workspace }"
    @submit.prevent
  >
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
      <template v-if="accepted && (workspace || !busy)">
        <UiErrorState
          v-if="error"
          :error="error"
          :title="
            command?.firstAssignment
              ? 'Не удалось подтвердить назначение и доступ к шагу «Точка и график»'
              : 'Тариф сохранён. Не удалось прочитать назначение'
          "
          :retry-label="command?.firstAssignment ? 'Проверить назначение' : undefined"
          :retryable="allowed"
          data-testid="tariff-accepted-read-error"
          @retry="retryAcceptedRead"
        />
        <div v-else-if="busy" role="status" class="flex justify-center py-16">
          <UiSpinner label="Проверяем назначение" />
        </div>
        <UiButton v-else :disabled="!allowed" @click="retryAcceptedRead"
          >Проверить назначение</UiButton
        >
      </template>
      <template v-else-if="recovering">
        <UiAlert
          class="mb-4"
          tone="warning"
          :title="
            recoveryOnly === 'accepted'
              ? 'Тариф сохранён'
              : recoveryOnly === 'unknown'
                ? 'Результат предыдущей команды неизвестен'
                : 'Проверка назначения'
          "
        >
          <template v-if="busy || current.isPending.value || current.isFetching.value">
            Проверяем назначение…
          </template>
          <template v-else-if="error || current.isError.value">
            Не удалось проверить назначение и доступ к следующему шагу.
          </template>
          <template v-else-if="current.data.value?.assignment">
            Действующий тариф — {{ tariffLabel(current.data.value.assignment.tariffId) }}.
          </template>
          <template v-else>Тариф ещё не назначен.</template>
        </UiAlert>
        <div class="flex flex-wrap justify-end gap-3">
          <UiButton variant="secondary" :disabled="busy" @click="cancel">Назад</UiButton>
          <UiButton
            v-if="tariffGate || error || current.isError.value"
            :disabled="!allowed"
            :loading="busy || current.isFetching.value"
            @click="retryRecoveryRead"
            >Проверить назначение</UiButton
          >
          <UiButton
            v-else-if="canContinue && !current.isFetching.value"
            :loading="continuing"
            @click="emit('complete')"
            >{{ continueLabel ?? 'К точке и графику' }}</UiButton
          >
        </div>
      </template>
      <UiErrorState
        v-else-if="checkAfterFailure && !busy"
        :error="error"
        title="Не удалось подтвердить тариф"
        retry-label="Проверить назначение"
        :retryable="allowed"
        @retry="checkFailedSelection"
      />
      <div v-else-if="checkAfterFailure" role="status" class="flex justify-center py-16">
        <UiSpinner label="Проверяем назначение" />
      </div>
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
        <div v-if="freeNow && !workspace" class="mb-3 flex items-center justify-between md:hidden">
          <span>{{ freePriceLabel }}</span>
          <span class="flex items-start gap-2">
            <span class="text-[28px] leading-[34px] font-semibold">0 ₽</span>
            <span
              v-if="onboardingFreeAccess.activeBeta"
              class="tariff-beta-badge mt-0.5"
              aria-hidden="true"
              >BETA</span
            >
          </span>
        </div>
        <div v-if="workspace" class="mb-3 flex items-center justify-between md:hidden">
          <span>В закрытой бете</span
          ><span class="text-[28px] leading-[34px] font-semibold"
            >0 ₽
            <span class="align-top rounded-full bg-success px-1.5 text-xs text-white"
              >BETA</span
            ></span
          >
        </div>
        <fieldset
          :disabled="
            !allowed ||
            busy ||
            continuing ||
            uncertain !== null ||
            conditionsChanged ||
            completed !== null
          "
          class="grid gap-2 md:grid-cols-3 md:gap-3"
          :data-writing="!workspace && writing ? '' : undefined"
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
              <span v-if="workspace" class="flex flex-col gap-1">
                <span class="text-base font-medium">В закрытой бете</span>
                <span class="flex items-start gap-2">
                  <span class="text-[44px] leading-[54px] font-semibold">0 ₽</span>
                  <span class="mt-1 rounded-full bg-success px-1.5 text-xs font-semibold text-white"
                    >BETA</span
                  >
                </span>
              </span>
              <span v-else class="flex flex-col gap-1">
                <template v-if="freeNow">
                  <span class="text-base font-medium">{{ freePriceLabel }}</span>
                  <span class="flex items-start gap-2">
                    <span class="text-[44px] leading-[54px] font-semibold">0 ₽</span>
                    <span
                      v-if="onboardingFreeAccess.activeBeta"
                      class="tariff-beta-badge"
                      aria-hidden="true"
                      >BETA</span
                    >
                  </span>
                  <span
                    >Обычно <s>{{ price(item.monthlyPriceMinor) }} ₽/мес.</s></span
                  >
                </template>
                <span v-else class="text-xl font-semibold"
                  >{{ price(item.monthlyPriceMinor) }} ₽/мес.</span
                >
              </span>
              <span class="flex flex-col gap-2 border-t border-line pt-4 text-base"
                ><span v-if="!workspace" class="font-semibold">
                  {{ item.locationLimit }}
                  {{
                    plural(item.locationLimit, 'торговая точка', 'торговые точки', 'торговых точек')
                  }} </span
                ><span class="font-semibold"
                  >{{ item.sourceLimit }}
                  {{ plural(item.sourceLimit, 'слот', 'слота', 'слотов') }} Telegram и VK</span
                ><span
                  >{{ item.messageThreshold.toLocaleString('ru-RU') }} сообщений в месяц</span
                ></span
              >
            </div>
            <div class="md:hidden">
              <span class="flex flex-wrap items-center justify-between gap-x-2">
                <span class="text-xl leading-[26px] font-semibold">{{ tariffLabel(item.id) }}</span>
                <span v-if="!workspace" class="text-sm font-semibold">
                  <template v-if="freeNow"
                    >Обычно <s>{{ price(item.monthlyPriceMinor) }} ₽/мес.</s></template
                  >
                  <template v-else>{{ price(item.monthlyPriceMinor) }} ₽/мес.</template>
                </span>
              </span>
              <p class="mt-1 text-base leading-[22px] text-secondary">
                {{ item.sourceLimit }} {{ plural(item.sourceLimit, 'слот', 'слота', 'слотов') }} ·
                <template v-if="workspace"
                  >{{ item.messageThreshold.toLocaleString('ru-RU') }} сообщений в месяц</template
                >
                <template v-else
                  >{{ item.locationLimit }}
                  {{
                    plural(item.locationLimit, 'торговая точка', 'торговые точки', 'торговых точек')
                  }}</template
                >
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
        <section v-if="!workspace" class="mt-3 grid gap-x-4 md:grid-cols-[1fr_auto]">
          <h2 class="self-center font-semibold max-md:order-1">Функции во всех тарифах</h2>
          <UiButton
            variant="ghost"
            class="tariff-help-trigger md:justify-self-end"
            :disabled="busy || continuing"
            @click="openHelp"
          >
            Подробнее о тарифах
          </UiButton>
          <p class="text-base max-md:order-2 md:col-span-2">
            Radar и AI-анализ переписок, рекомендации, личные уведомления в Telegram, учёт
            подтверждённых оплат клиентов и аналитика.
          </p>
        </section>
        <UiAlert v-if="!workspace" tone="info" title="Срок бесплатного доступа" class="mt-3">
          {{ onboardingFreeAccess.copy }}
          <UiButton
            v-if="freeAccess?.status === 'UNAVAILABLE'"
            variant="ghost"
            :disabled="busy || continuing"
            :loading="current.isFetching.value"
            @click="current.refetch()"
            >Повторить чтение срока</UiButton
          >
        </UiAlert>
        <UiAlert v-else tone="info" title="Срок бесплатного доступа" class="mt-6 max-md:mt-3"
          >Бета длится по 31 марта 2027 года. Доступ останется бесплатным по 14 апреля
          включительно.</UiAlert
        >
        <section
          class="mt-3 rounded-2xl border border-line bg-paper px-6 py-5 max-md:px-4 max-md:py-3"
          aria-live="polite"
          data-testid="tariff-state-panel"
        >
          <div class="flex flex-col gap-0 md:flex-row md:flex-wrap md:justify-between md:gap-2">
            <h2 class="text-xl font-semibold">{{ heading }}</h2>
            <p
              v-if="displayedTerms || completed"
              class="text-[15px] leading-[22px] font-semibold text-[#46546c]"
            >
              {{
                completed
                  ? termsLabel(completed.assignment.termsVersion)
                  : checkedUnchanged && uncertain
                    ? `Предложение ${tariffLabel(uncertain.body.tariffId)} ${termsLabel(uncertain.body.termsVersion).replace(/^Условия /, '')}`
                    : retained && current.data.value?.assignment
                      ? declinedOffer
                        ? `Предложение ${tariffLabel(declinedOffer.id)} ${termsLabel(declinedOffer.termsVersion).replace(/^Условия /, '')}`
                        : termsLabel(current.data.value.assignment.termsVersion)
                      : displayedTerms && termsLabel(displayedTerms)
              }}
            </p>
          </div>
          <p v-if="writing" class="mt-2 text-base">
            <template v-if="writeIssued || accepted || workspace">
              Запрос отправлен. Дождитесь результата. Повторное подтверждение не требуется.
            </template>
            <template v-else>Проверяем условия перед отправкой.</template>
          </p>
          <p v-else-if="completed" class="mt-2 text-base">
            <template v-if="completed.matched">
              Назначение {{ tariffLabel(completed.assignment.tariffId) }} подтверждено.
              <template v-if="comparison">
                Использовано {{ current.data.value?.locationUsed }} из
                {{ current.data.value?.locationLimit }} точек. Данные, расход и период сохранены.
              </template>
              <template v-else
                >Теперь можно перейти к точке и графику. Подписка и списание не
                подключены.</template
              >
            </template>
            <template v-else>Действует текущее назначение компании.</template>
          </p>
          <p v-else-if="checkedUnchanged && uncertain" class="mt-2 text-base">
            Проверка завершена.
            <template v-if="activeAssignment"
              >Действует {{ tariffLabel(activeAssignment.tariffId) }}.</template
            >
            <template v-else>Назначение отсутствует.</template>
            <template v-if="canReplay">
              Можно повторить подтверждение {{ tariffLabel(uncertain.body.tariffId) }}.</template
            >
          </p>
          <p v-else-if="uncertain" class="mt-2 text-base">
            Ответ на подтверждение {{ tariffLabel(uncertain.body.tariffId) }} не получен. Проверьте,
            какой тариф действует сейчас. Новый запрос на смену при проверке не отправляется.
          </p>
          <div v-else-if="retained" class="mt-2 text-base">
            <p>
              Новые условия{{ declinedOffer ? ` ${tariffLabel(declinedOffer.id)}` : '' }} не
              приняты.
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
            <UiButton
              v-if="canReviewCurrentOffer && allowed"
              variant="ghost"
              @click="reviewCurrentOffer"
            >
              Посмотреть новые условия
            </UiButton>
          </div>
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
            Выберите тариф, затем подтвердите его.
            <template v-if="workspace">В закрытой бете доступ по любому тарифу стоит 0 ₽.</template>
          </p>
          <p v-else class="mt-2 text-base">
            <template v-if="activeAssignment && !workspace">
              Сейчас действует {{ tariffLabel(activeAssignment.tariffId) }}.
            </template>
            Можно использовать до {{ plan.locationLimit }} точек.
            <template v-if="workspace">С 15 апреля для доступа потребуется подписка.</template>
            Данные компании сохранятся.
            <template v-if="plan"
              >Оплата {{ price(plan.monthlyPriceMinor) }} ₽ в месяц — только с вашего отдельного
              согласия.</template
            >
          </p>
        </section>
        <div v-if="workspace && !busy && !uncertain && !retained" class="mt-3 flex justify-end">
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
        <p v-if="workspace && uncertain && readChecked" class="mt-3 text-sm">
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
        v-if="(!accepted || (!workspace && busy)) && !recovering && !checkAfterFailure"
        class="onboarding-actions flex flex-wrap items-center justify-between gap-3"
        :class="workspace ? 'mt-6 md:mt-8 lg:mt-[62px]' : ''"
      >
        <p class="text-sm text-secondary max-md:hidden">
          {{
            comparison
              ? `${organization.data.value?.name ?? 'Организация'} · ${comparisonSource ?? 'Точки'}`
              : workspace || busy || uncertain
                ? organization.data.value?.name
                : 'Далее: Точка и график'
          }}
        </p>
        <div class="flex flex-1 justify-end gap-3" :class="{ 'max-md:flex-col': !workspace }">
          <UiButton
            v-if="!busy && !uncertain && !completed"
            class="tariff-cancel"
            :class="comparison ? 'md:w-[92px] md:px-0!' : ''"
            variant="secondary"
            :disabled="busy || continuing || uncertain !== null"
            @click="cancel"
            >{{ workspace || comparison ? 'Отмена' : 'Назад' }}</UiButton
          >
          <template v-if="uncertain">
            <UiButton
              v-if="checkedUnchanged && activeAssignment"
              :disabled="busy || !allowed"
              :loading="continuing"
              :variant="canReplay ? 'secondary' : 'primary'"
              :class="{ 'max-md:hidden': comparison && canReplay }"
              @click="continueWithCurrent"
              >{{
                comparison && canReplay ? 'Отмена' : (continueLabel ?? 'К точке и графику')
              }}</UiButton
            >
            <UiButton
              v-if="checkedUnchanged && canReplay"
              :loading="busy"
              :disabled="!allowed"
              @click="replay"
            >
              Повторить подтверждение
            </UiButton>
            <UiButton
              v-else-if="checkedUnchanged && !activeAssignment"
              :disabled="busy || !allowed"
              @click="reconsider"
            >
              Проверить новые условия
            </UiButton>
            <UiButton
              v-else-if="!checkedUnchanged"
              :loading="busy"
              :disabled="!allowed"
              @click="reconcile"
            >
              Проверить назначение
            </UiButton>
          </template>
          <UiButton
            v-else-if="retained || completed"
            :disabled="!canContinue || loading || failed || busy"
            :loading="continuing"
            @click="complete(epoch)"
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
                    ? firstSelection
                      ? 'Подтвердить и продолжить'
                      : `Подтвердить ${tariffLabel(plan.id)}`
                    : 'Подтвердить тариф'
            }}<span
              v-if="plan && !busy && !blockedChange"
              class="flex size-5 items-center justify-center"
              ><img :src="arrowIcon" alt="" width="13.6" height="11.6" /></span
          ></UiButton>
        </div>
      </div>
      <TariffConditions
        :open="helpOpen"
        :invoker="helpInvoker"
        :organization-name="organization.data.value?.name"
        :catalog="catalog.data.value"
        :assignment="current.data.value?.assignment"
        :free-access="current.data.value?.freeAccess"
        :free-access-copy-override="workspace ? undefined : onboardingFreeAccess.copy"
        :selected-plan="plan"
        :onboarding="!workspace"
        @close="helpOpen = false"
      />
    </template>
  </component>
</template>

<style scoped>
.tariff-confirm :deep(svg) {
  order: 1;
  width: 20px;
  height: 20px;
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
.tariff-beta-badge {
  display: inline-flex;
  width: 42px;
  height: 18px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background-color: var(--color-success);
  color: white;
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
}

fieldset[data-writing] .tariff-card {
  cursor: wait;
  color: var(--color-secondary);
  box-shadow: none;
}
fieldset[data-writing] .tariff-card:not(.border-brand) {
  border-color: var(--color-line);
}
.tariff-help-trigger {
  padding-inline: 0;
  font-size: 15px;
}
@media (max-width: 767px) {
  .tariff-help-trigger {
    justify-self: start;
    height: 40px;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .onboarding-tariff {
    display: flex;
    flex: 1;
    flex-direction: column;
  }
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
  .onboarding-tariff .tariff-card {
    min-height: 312px;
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
