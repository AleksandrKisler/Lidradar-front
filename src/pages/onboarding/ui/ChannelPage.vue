<script setup lang="ts">
/** Шаг 5 V2. Ключи только в памяти поля до отправки; повтор VK использует repair того же ID. */
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useQueryClient } from '@tanstack/vue-query'
import { isApiError, isUnknownResult } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiChannelMark,
  UiErrorState,
  UiGlyph,
  UiField,
  UiInput,
  UiPageIntro,
  UiPasswordInput,
  UiSelect,
  UiSpinner,
  keepTabInside,
  vnextClearIcon,
  vnextCloseIcon,
} from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useLocationsQuery } from '@/entities/location'
import {
  BOT_TOKEN_PATTERN,
  connectChannel,
  integrationKeys,
  repairVKConnection,
  useConnectionsQuery,
  type ChannelConnection,
  type ConnectorProvider,
} from '@/entities/integration'
import { organizationKeys, useOrganizationQuery } from '@/entities/organization'
import { TelegramInstructionDialog } from '@/features/connect-channel'
import { TariffConditions } from '@/features/organization/select-tariff'
import { useOnboardingNavigation } from '../model/navigation'
import { useOnboardingState } from '../model/state'
import { useOnboardingTariffAction } from '../model/tariff-action'
import { tariffLabel, useOnboardingTariff } from '../model/tariff'
import { sourceFailure, sourceReady, sourceRepair, sourceView } from '../model/source-state'
import vkLogo from './assets/vk.svg?no-inline'

const router = useRouter()
const session = useSessionStore()
const queryClient = useQueryClient()
const navigation = useOnboardingNavigation()
const onboarding = useOnboardingState()
const organization = useOrganizationQuery(() => session.tenantId)
const locations = useLocationsQuery(() => session.tenantId)
const organizationCaption = computed(() => {
  const name = organization.data.value?.name
  return name ? (/^студия(?:\s|$)/iu.test(name) ? name : `Студия ${name}`) : 'Компания'
})
const allowed = computed(() => session.can('integration.manage'))
const connections = useConnectionsQuery(() => (allowed.value ? session.tenantId : null), {
  pollVK: true,
})
const { current: tariff, catalog } = useOnboardingTariff(() =>
  allowed.value ? session.tenantId : null,
)
const confirmedTariff = computed(() =>
  navigation
    ? navigation.facts.value?.tariff
    : tariff.isError.value
      ? undefined
      : tariff.data.value,
)
const provider = ref<'VK_COMMUNITY' | 'CONNECTED_BUSINESS_BOT'>('VK_COMMUNITY')
const drafts = reactive({
  VK_COMMUNITY: { name: '', locationId: '', token: '' },
  CONNECTED_BUSINESS_BOT: { name: '', locationId: '', token: '' },
})
const draft = computed(() => drafts[provider.value])
function clearField(field: 'name' | 'token', id: string): void {
  draft.value[field] = ''
  document.getElementById(id)?.focus()
}
const busy = ref(false)
const error = ref<string | null>(null)
const invalid = ref(false)
const pending = ref<{
  key: string
  provider: ConnectorProvider
  locationId: string
  name: string
} | null>(null)
const repairIntent = ref<{ id: string; key: string; generation: number; replace: boolean } | null>(
  null,
)
const acceptedVK = ref<ChannelConnection | null>(null)
const conditionsOpen = ref(false)
const warningOpen = ref(false)
const comparing = ref(false)
const tariffTrigger = ref<HTMLElement | null>(null)
const tariffReturnFocus = () => tariffTrigger.value
const tariffConditionsData = computed(() => ({
  ...(catalog.data.value ? { catalog: catalog.data.value } : {}),
  assignment: confirmedTariff.value?.assignment ?? null,
  ...(confirmedTariff.value?.freeAccess ? { freeAccess: confirmedTariff.value.freeAccess } : {}),
}))
const canCompare = computed(
  () => provider.value === 'VK_COMMUNITY' && session.can('organization.manage'),
)
const canOpenConditions = computed(
  () =>
    allowed.value && !busy.value && !comparing.value && Boolean(confirmedTariff.value?.assignment),
)
function openConditions(invoker: HTMLElement): void {
  if (!canOpenConditions.value) return
  tariffTrigger.value = invoker
  conditionsOpen.value = true
}
useOnboardingTariffAction(openConditions, canOpenConditions)

const instruction = ref(false)
const instructionTrigger = ref<HTMLButtonElement | null>(null)
const instructionReturn = () => instructionTrigger.value
const pageRoot = ref<HTMLElement | null>(null)
function returnToTariffTrigger(event: Event): void {
  const trigger = tariffReturnFocus()
  if (trigger?.isConnected) {
    event.preventDefault()
    trigger.focus()
  }
}
function openInstruction(event: MouseEvent): void {
  instructionTrigger.value = event.currentTarget as HTMLButtonElement
  instruction.value = true
}
const live = computed(() =>
  (connections.data.value ?? []).filter((item) => item.status !== 'DISCONNECTED'),
)
const vkConnection = computed(() => {
  const saved = live.value.find((item) => item.provider === 'VK_COMMUNITY')
  const accepted = acceptedVK.value
  return accepted &&
    (!saved ||
      (saved.id === accepted.id && (saved.vk?.generation ?? 0) < (accepted.vk?.generation ?? 0)))
    ? accepted
    : (saved ?? null)
})
const connection = computed(() =>
  provider.value === 'VK_COMMUNITY'
    ? vkConnection.value
    : (live.value.find((item) => item.provider === provider.value) ?? null),
)
const ready = computed(() => allowed.value && sourceReady(connection.value) && !failed.value)
const view = computed(() => (connection.value ? sourceView(connection.value) : null))
const repairAction = computed(() => sourceRepair(connection.value))
const replaceToken = computed(() => repairAction.value === 'replace')
const checking = computed(
  () =>
    connection.value?.provider === 'VK_COMMUNITY' &&
    ['CHECKING', 'RECOVERING'].includes(connection.value.vk?.phase ?? ''),
)
const loading = computed(
  () => allowed.value && (connections.isPending.value || locations.isPending.value),
)
const failed = computed(() => connections.isError.value || locations.isError.value)
const full = computed(() => {
  const value = confirmedTariff.value
  return value?.sourceLimit != null && value.sourceUsed >= value.sourceLimit
})
const options = computed(() =>
  (locations.data.value ?? [])
    .filter((item) => item.active)
    .map((item) => ({ value: item.id, label: item.name })),
)
const nameValid = computed(
  () => draft.value.name.trim().length > 0 && draft.value.name.trim().length <= 200,
)
const tokenValid = computed(() =>
  provider.value === 'VK_COMMUNITY'
    ? draft.value.token.trim().length > 0 && draft.value.token.trim().length <= 4096
    : BOT_TOKEN_PATTERN.test(draft.value.token.trim()),
)
const fieldsValid = computed(
  () =>
    nameValid.value &&
    tokenValid.value &&
    options.value.some((item) => item.value === draft.value.locationId),
)
function defaults(key: keyof typeof drafts) {
  const name = organization.data.value?.name
  return {
    name: name ? `${name} · ${key === 'VK_COMMUNITY' ? 'VK' : 'Telegram'}` : '',
    locationId: options.value.length === 1 ? options.value[0]!.value : '',
    token: '',
  }
}
function hasDraft(key: keyof typeof drafts): boolean {
  const entry = drafts[key]
  if (entry.token) return true
  const original = defaults(key)
  return (
    !live.value.some((item) => item.provider === key) &&
    (entry.name !== original.name || entry.locationId !== original.locationId)
  )
}
const warningSource = computed(() => {
  if (!hasDraft('VK_COMMUNITY')) return 'Telegram'
  return hasDraft('CONNECTED_BUSINESS_BOT') ? 'VK и Telegram' : 'VK'
})
const warningText = computed(() => {
  if (warningSource.value === 'VK')
    return 'Несохранённые данные подключения VK будут сброшены. Если вы вернётесь к тарифам, ключ сообщества потребуется ввести заново.'
  return `Несохранённые данные подключения ${warningSource.value} будут сброшены. Сохранённые подключения останутся.`
})
let epoch = 0
let reconcilingNavigation = false
onBeforeRouteLeave(() => !busy.value || reconcilingNavigation)
function clearTokens(): void {
  drafts.VK_COMMUNITY.token = ''
  drafts.CONNECTED_BUSINESS_BOT.token = ''
}
onBeforeUnmount(() => {
  epoch++
  clearTokens()
})
watch(
  [() => session.user?.id, () => session.tenantId, () => session.role, allowed],
  () => {
    epoch++
    clearTokens()
    pending.value = null
    repairIntent.value = null
    acceptedVK.value = null
    error.value = null
    invalid.value = false
    busy.value = false
    reconcilingNavigation = false
    comparing.value = false
    conditionsOpen.value = false
    warningOpen.value = false
    tariffTrigger.value = null
    instruction.value = false
    instructionTrigger.value = null
    for (const item of Object.values(drafts)) {
      item.name = ''
      item.locationId = ''
    }
  },
  { flush: 'sync' },
)
watch(provider, () => {
  error.value = null
  invalid.value = false
})
watch(
  [
    () => organization.data.value?.name,
    options,
    allowed,
    () => session.tenantId,
    () => session.user?.id,
  ],
  () => {
    if (!allowed.value) return
    for (const key of ['VK_COMMUNITY', 'CONNECTED_BUSINESS_BOT'] as const) {
      const initial = defaults(key)
      drafts[key].name ||= initial.name
      drafts[key].locationId ||= initial.locationId
    }
  },
  { immediate: true },
)
watch(
  () => acceptedVK.value?.id ?? null,
  (id, _previous, onCleanup) => {
    if (!id) return
    // The list query polls VK once the connection appears in its response.
    const timer = setInterval(() => void connections.refetch(), 4000)
    onCleanup(() => clearInterval(timer))
  },
)
watch(
  () => connections.data.value,
  (items) => {
    const accepted = acceptedVK.value
    if (
      accepted &&
      items?.some(
        (item) =>
          item.id === accepted.id &&
          (item.status === 'DISCONNECTED' ||
            (item.vk?.generation ?? 0) >= (accepted.vk?.generation ?? 0)),
      )
    )
      acceptedVK.value = null
    const command = pending.value
    if (
      command &&
      items?.some((item) => item.provider === command.provider && item.status !== 'DISCONNECTED')
    )
      pending.value = null
  },
)
async function refresh(): Promise<void> {
  if (!allowed.value) return
  await Promise.all([connections.refetch(), locations.refetch(), tariff.refetch()])
}
async function publish(tenant: string, run: number): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: integrationKeys.list(tenant) }),
    queryClient.invalidateQueries({ queryKey: organizationKeys.onboarding(tenant) }),
    tariff.refetch(),
  ])
  if (run === epoch) await refreshNavigation(run)
}
async function refreshNavigation(run: number): Promise<void> {
  if (!navigation) return
  reconcilingNavigation = true
  try {
    await navigation.refresh()
  } finally {
    if (run === epoch) reconcilingNavigation = false
  }
}
async function refreshAfterFailure(code: string, run: number): Promise<void> {
  if (code === 'TARIFF_SELECTION_REQUIRED') {
    if (navigation) await refreshNavigation(run)
    else await refresh()
    return
  }
  await refresh()
  if (run === epoch && connection.value && pending.value?.provider === connection.value.provider)
    pending.value = null
}
function markAccepted(result: ChannelConnection): void {
  const { id, name, locationId, vk, capabilities, createdAt, updatedAt } = result
  if (!vk) return
  // Only a subsequent GET may establish health. The command response may also contain a secret.
  acceptedVK.value = {
    id,
    name,
    locationId,
    capabilities,
    createdAt,
    updatedAt,
    provider: 'VK_COMMUNITY',
    status: 'DEGRADED',
    vk: { ...vk, phase: 'CHECKING', nextAction: 'WAIT' },
    lastErrorCode: null,
    lastEventAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
  }
}
async function connect(): Promise<void> {
  if (
    busy.value ||
    comparing.value ||
    !allowed.value ||
    !session.tenantId ||
    loading.value ||
    failed.value ||
    full.value ||
    !confirmedTariff.value ||
    connection.value
  )
    return
  invalid.value = true
  if (!fieldsValid.value) return
  const run = epoch
  const tenant = session.tenantId
  const selected = provider.value
  const form = drafts[selected]
  if (
    pending.value &&
    (pending.value.provider !== selected ||
      pending.value.name !== form.name.trim() ||
      pending.value.locationId !== form.locationId)
  )
    return
  const intent = pending.value ?? {
    key: createUuid(),
    provider: selected,
    name: form.name.trim(),
    locationId: form.locationId,
  }
  pending.value = intent
  busy.value = true
  error.value = null
  const token = form.token.trim()
  form.token = ''
  try {
    const result = await connectChannel(tenant, selected, {
      name: intent.name,
      locationId: intent.locationId,
      clientRequestId: intent.key,
      ...(selected === 'VK_COMMUNITY' ? { vk: { accessToken: token } } : { botToken: token }),
    })
    if (run !== epoch) return
    pending.value = null
    invalid.value = false
    if (selected === 'VK_COMMUNITY') markAccepted(result)
    await publish(tenant, run)
    if (run === epoch && provider.value === selected) {
      await nextTick()
      if (run === epoch && provider.value === selected)
        pageRoot.value
          ?.querySelector<HTMLElement>('[data-testid="source-connection-heading"]')
          ?.focus()
    }
  } catch (failure) {
    if (run !== epoch) return
    const code = isApiError(failure) ? failure.code : ''
    error.value = sourceFailure(code)
    if (
      !isUnknownResult(failure) &&
      !(
        isApiError(failure) &&
        ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'].includes(failure.code)
      )
    )
      pending.value = null
    await refreshAfterFailure(code, run)
  } finally {
    if (run === epoch) busy.value = false
  }
}
async function repair(): Promise<void> {
  const item = connection.value
  if (
    busy.value ||
    comparing.value ||
    !allowed.value ||
    !session.tenantId ||
    !item?.vk ||
    !repairAction.value ||
    failed.value
  )
    return
  if (replaceToken.value && !tokenValid.value) {
    invalid.value = true
    return
  }
  const run = epoch
  const tenant = session.tenantId
  busy.value = true
  error.value = null
  const token = draft.value.token.trim()
  const previous = repairIntent.value
  const intent =
    previous?.id === item.id &&
    previous.generation === item.vk.generation &&
    previous.replace === replaceToken.value
      ? previous
      : {
          id: item.id,
          key: createUuid(),
          generation: item.vk.generation,
          replace: replaceToken.value,
        }
  repairIntent.value = intent
  draft.value.token = ''
  try {
    const result = await repairVKConnection(tenant, item.id, {
      expectedGeneration: intent.generation,
      clientRequestId: intent.key,
      ...(intent.replace ? { vk: { accessToken: token } } : {}),
    })
    if (run === epoch) {
      repairIntent.value = null
      markAccepted(result)
      await publish(tenant, run)
    }
  } catch (failure) {
    if (run !== epoch) return
    const code = isApiError(failure) ? failure.code : ''
    error.value = sourceFailure(code)
    if (
      !isUnknownResult(failure) &&
      !(
        isApiError(failure) &&
        ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'].includes(failure.code)
      )
    )
      repairIntent.value = null
    await refreshAfterFailure(code, run)
  } finally {
    if (run === epoch) busy.value = false
  }
}
async function compare(): Promise<void> {
  if (!canCompare.value || !allowed.value || busy.value || comparing.value) return
  const run = epoch
  comparing.value = true
  try {
    if (pending.value || repairIntent.value || vkConnection.value) {
      const read = await connections.refetch()
      if (run !== epoch) return
      if (read.isError) {
        error.value = 'Не удалось проверить сохранённое подключение. Повторите попытку.'
        conditionsOpen.value = false
        return
      }
    }
    conditionsOpen.value = false
    if (hasDraft('VK_COMMUNITY') || hasDraft('CONNECTED_BUSINESS_BOT')) {
      await nextTick()
      if (run === epoch) warningOpen.value = true
    } else {
      await goToTariffs()
    }
  } finally {
    if (run === epoch) comparing.value = false
  }
}
async function goToTariffs(): Promise<void> {
  if (!onboarding || !canCompare.value || !allowed.value || busy.value) return
  const run = epoch
  const origin = onboarding.tariffOrigin.value
  onboarding.tariffOrigin.value = 'channel'
  try {
    await router.push({ name: 'onboarding-plan', query: { from: 'channel' } })
  } finally {
    if (run === epoch) {
      if (router.currentRoute.value.name === 'onboarding-plan') {
        clearTokens()
        warningOpen.value = false
      } else {
        onboarding.tariffOrigin.value = origin
        if (!warningOpen.value) tariffReturnFocus()?.focus()
      }
    }
  }
}
async function confirmCompare(): Promise<void> {
  if (comparing.value) return
  const run = epoch
  comparing.value = true
  try {
    await goToTariffs()
  } finally {
    if (run === epoch) comparing.value = false
  }
}
function exit(): void {
  if (!busy.value) void router.push({ name: 'radar' })
}
</script>

<template>
  <div ref="pageRoot" class="channel-page">
    <UiPageIntro
      class="channel-intro"
      :measure="840"
      title="Источник сообщений"
      :description="`Выберите канал, чтобы настроить подключение${organization.data.value ? ` для студии ${organization.data.value.name}` : ''}.`"
    />
    <div class="source-controls mb-4">
      <p class="source-company min-w-0 text-base md:hidden">{{ organizationCaption }}</p>
      <div
        class="source-tabs grid grid-cols-4 gap-1 rounded-[24px] border border-white bg-paper/50 p-1 shadow-sm"
        role="group"
        aria-label="Источник сообщений"
      >
        <button
          v-for="item in [
            { key: 'CONNECTED_BUSINESS_BOT', label: 'Telegram' },
            { key: 'VK_COMMUNITY', label: 'VK' },
          ]"
          :key="item.key"
          type="button"
          :aria-pressed="provider === item.key"
          :disabled="busy || comparing"
          :class="[
            'min-h-10 rounded-[20px] px-3 text-sm md:min-w-[110px] md:text-base',
            provider === item.key ? 'bg-brand font-semibold text-white' : 'text-ink',
          ]"
          @click="provider = item.key as typeof provider"
        >
          {{ item.label }}
        </button>
        <button type="button" disabled class="min-h-10 text-sm text-muted md:px-3 md:text-base">
          MAX</button
        ><button type="button" disabled class="min-h-10 text-sm text-muted md:px-3 md:text-base">
          WhatsApp
        </button>
      </div>
      <p
        v-if="confirmedTariff"
        class="source-quota text-right text-sm font-semibold text-secondary"
      >
        <button
          v-if="confirmedTariff.assignment"
          type="button"
          class="font-semibold text-link hover:underline"
          :disabled="!canOpenConditions"
          @click="openConditions($event.currentTarget as HTMLElement)"
        >
          {{ tariffLabel(confirmedTariff.assignment.tariffId) }}
        </button>
        <template v-else>Источники</template>
        · <span class="max-md:hidden">занят</span> {{ confirmedTariff.sourceUsed }} из
        {{ confirmedTariff.sourceLimit ?? '—' }} слотов
      </p>
      <p v-else class="source-quota text-right text-sm text-secondary">
        {{ tariff.isError.value ? 'Не удалось проверить лимит' : 'Проверяем лимит…' }}
      </p>
    </div>
    <UiAlert
      v-if="allowed && provider === 'CONNECTED_BUSINESS_BOT' && vkConnection && !failed"
      class="mb-4"
      :tone="sourceReady(vkConnection) && !connections.isError.value ? 'success' : 'info'"
      :title="
        sourceReady(vkConnection) && !connections.isError.value
          ? 'VK подключён'
          : vkConnection.vk?.phase === 'ACTION_REQUIRED'
            ? 'VK требует внимания'
            : 'VK ожидает проверки'
      "
      >{{ vkConnection.name }}. Состояние сохранено на вкладке VK.</UiAlert
    >
    <div v-if="loading" role="status" class="flex justify-center rounded-card bg-paper py-16">
      <UiSpinner label="Загрузка подключений" />
    </div>
    <UiErrorState
      v-else-if="failed"
      :error="connections.error.value ?? locations.error.value"
      title="Не удалось проверить подключение"
      @retry="refresh"
    />
    <UiAlert v-else-if="!allowed" tone="info" title="Источник подключает владелец"
      >Обратитесь к владельцу организации.</UiAlert
    >
    <section v-else class="source-card rounded-[24px] border border-line bg-paper p-4 md:p-6">
      <template v-if="connection && view">
        <div class="mb-4 flex items-center gap-3 md:mb-5">
          <img
            v-if="provider === 'VK_COMMUNITY'"
            :src="vkLogo"
            class="shrink-0 max-md:order-2 max-md:ml-auto"
            width="28"
            height="28"
            alt=""
          /><UiChannelMark v-else kind="telegram" class="max-md:order-2 max-md:ml-auto" />
          <div class="min-w-0 break-words">
            <h2 data-testid="source-connection-heading" tabindex="-1" class="text-xl font-semibold">
              {{ connection.name }}
            </h2>
            <p class="text-sm text-secondary">
              Точка «{{
                locations.data.value?.find((item) => item.id === connection?.locationId)?.name ??
                'Вся организация'
              }}»
            </p>
          </div>
        </div>
        <UiAlert
          class="source-status"
          :tone="view.tone"
          :title="view.title"
          :icon="ready ? 'check' : undefined"
        >
          <template v-if="checking" #icon><UiGlyph name="clock" class="size-5" /></template>
          {{ view.text }}
        </UiAlert>
        <UiField
          v-if="replaceToken"
          v-slot="{ id, describedBy, invalid: fieldInvalid }"
          label="Новый ключ сообщества"
          :error="invalid && !tokenValid ? 'Вставьте новый ключ сообщества.' : undefined"
          description="Скопируйте новый ключ в VK из раздела «Работа с API» → «Ключи доступа»."
          class="mt-4"
          ><div class="relative [&_.ui-input]:pr-[66px] [&_span]:right-10">
            <UiPasswordInput
              :id="id"
              v-model="draft.token"
              indicator-only
              autocomplete="new-password"
              name="vkReplacementToken"
              :described-by="describedBy"
              :invalid="fieldInvalid"
              :disabled="busy"
            />
            <button
              v-if="draft.token && !busy"
              class="source-field-clear"
              type="button"
              aria-label="Очистить ключ"
              @click="clearField('token', id)"
            >
              <img :src="vnextClearIcon" alt="" />
            </button></div
        ></UiField>
        <dl
          v-if="connection.lastErrorCode === 'VK_LONG_POLL_DISABLED'"
          class="mt-4 space-y-1 text-[15px] leading-[22px]"
        >
          <dt class="font-semibold">Версия API</dt>
          <dd>Включите Long Poll API и выберите версию 5.199.</dd>
          <dt class="pt-2 font-semibold">Типы событий</dt>
          <dd>Включите message_new (входящие сообщения) и message_reply (ответы сообщества).</dd>
        </dl>
        <p v-if="replaceToken" class="mt-4 text-[15px] leading-[22px] text-secondary">
          После проверки ключ заменится в этом подключении. Дополнительный слот не потребуется.
        </p>
        <p
          v-else-if="repairAction === 'settings'"
          class="mt-4 text-[15px] leading-[22px] text-secondary"
        >
          Сохраните настройки в VK и проверьте подключение ещё раз. Оно продолжит занимать тот же
          слот.
        </p>
        <p v-else class="mt-4 text-[15px] leading-[22px] text-secondary">
          {{
            checking
              ? 'Текущий статус можно посмотреть в разделе «Настройки» → «Интеграции».'
              : 'Управлять подключением можно в разделе «Настройки» → «Интеграции».'
          }}
        </p>
      </template>
      <form v-else id="onboarding-source-form" novalidate @submit.prevent="connect">
        <div class="source-form-heading mb-4 flex items-center justify-between gap-3">
          <h2 class="text-xl font-semibold">
            <span class="md:hidden">{{
              provider === 'VK_COMMUNITY' ? 'Сообщество VK' : 'Подключение Telegram'
            }}</span
            ><span class="max-md:hidden">{{
              provider === 'VK_COMMUNITY' ? 'Подключение сообщества VK' : 'Подключение Telegram'
            }}</span>
          </h2>
          <img
            v-if="provider === 'VK_COMMUNITY'"
            :src="vkLogo"
            width="28"
            height="28"
            alt=""
          /><UiChannelMark v-else kind="telegram" />
        </div>
        <fieldset :disabled="busy" class="flex flex-col gap-4">
          <div class="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]">
            <UiField
              v-slot="{ id, describedBy, invalid: fieldInvalid }"
              label="Точка"
              :error="invalid && !draft.locationId ? 'Выберите точку.' : undefined"
              ><UiSelect
                :id="id"
                v-model="draft.locationId"
                :options="[{ value: '', label: 'Выберите точку' }, ...options]"
                :disabled="pending !== null"
                name="connectionLocation"
                :described-by="describedBy"
                :invalid="fieldInvalid"
            /></UiField>
            <UiField
              v-slot="{ id, describedBy, invalid: fieldInvalid }"
              label="Название подключения"
              :error="invalid && !nameValid ? 'Укажите название до 200 символов.' : undefined"
              ><div class="relative">
                <UiInput
                  :id="id"
                  v-model="draft.name"
                  class="pr-11"
                  :maxlength="200"
                  :disabled="pending !== null"
                  name="connectionName"
                  :described-by="describedBy"
                  :invalid="fieldInvalid"
                />
                <button
                  v-if="draft.name && !busy && !pending"
                  class="source-field-clear"
                  type="button"
                  aria-label="Очистить название"
                  @click="clearField('name', id)"
                >
                  <img :src="vnextClearIcon" alt="" />
                </button></div
            ></UiField>
          </div>
          <UiField
            v-slot="{ id, describedBy, invalid: fieldInvalid }"
            :label="provider === 'VK_COMMUNITY' ? 'Ключ сообщества' : 'Токен бота'"
            :error="
              invalid && !tokenValid
                ? provider === 'VK_COMMUNITY'
                  ? 'Вставьте ключ сообщества.'
                  : 'Проверьте формат токена бота.'
                : undefined
            "
            ><div class="relative [&_.ui-input]:pr-[66px] [&_span]:right-10">
              <UiPasswordInput
                :id="id"
                v-model="draft.token"
                indicator-only
                autocomplete="new-password"
                :name="provider === 'VK_COMMUNITY' ? 'vkToken' : 'botToken'"
                :described-by="describedBy"
                :invalid="fieldInvalid"
                :disabled="busy"
              />
              <button
                v-if="draft.token && !busy"
                class="source-field-clear"
                type="button"
                aria-label="Очистить ключ или токен"
                @click="clearField('token', id)"
              >
                <img :src="vnextClearIcon" alt="" />
              </button></div
          ></UiField>
        </fieldset>
        <p class="source-key-help mt-2 text-sm text-secondary">
          <span class="max-md:hidden">{{
            provider === 'VK_COMMUNITY'
              ? 'Ключ можно скопировать в разделе «Работа с API» → «Ключи доступа».'
              : 'Скопируйте API-токен своего бота в официальном @BotFather.'
          }}</span>
          <span class="md:hidden">{{
            provider === 'VK_COMMUNITY'
              ? 'VK → «Работа с API» → «Ключи доступа».'
              : 'Скопируйте API-токен бота в @BotFather.'
          }}</span>
        </p>
        <section
          class="mt-5 rounded-control bg-action-pale p-4 max-md:hidden md:p-5"
          :class="{ 'source-telegram-help': provider === 'CONNECTED_BUSINESS_BOT' }"
        >
          <h3 class="mb-3 text-base font-semibold">
            {{ provider === 'VK_COMMUNITY' ? 'Что настроить в VK' : 'Что настроить в Telegram' }}
          </h3>
          <dl
            v-if="provider === 'VK_COMMUNITY'"
            class="grid gap-x-4 gap-y-3 text-base md:grid-cols-[130px_minmax(0,1fr)]"
          >
            <dt class="font-semibold">Сообщения</dt>
            <dd>Включите сообщения сообщества в разделе «Сообщения».</dd>
            <dt class="font-semibold">Права ключа</dt>
            <dd>
              В разделе «Работа с API» создайте ключ с правами «Сообщения сообщества» и «Управление
              сообществом».
            </dd>
            <dt class="font-semibold">Long Poll API</dt>
            <dd>
              Включите Long Poll API версии 5.199. Выберите события message_new (входящие сообщения)
              и message_reply (ответы сообщества).
            </dd>
          </dl>
          <template v-else>
            <dl class="grid grid-cols-[130px_minmax(0,1fr)] gap-x-4 gap-y-3 text-base">
              <dt class="font-semibold">Создание бота</dt>
              <dd>В официальном @BotFather создайте бота и скопируйте его API-токен.</dd>
              <dt class="font-semibold">Secretary Mode</dt>
              <dd>В настройках созданного бота в @BotFather включите Secretary Mode.</dd>
              <dt class="font-semibold">Выбор чатов</dt>
              <dd>
                В Telegram откройте «Настройки» → «Изм.» → «Автоматизация чатов». Выберите бота и
                чаты с клиентами.
              </dd>
            </dl>
            <UiButton
              variant="secondary"
              class="source-telegram-instruction mt-3"
              aria-haspopup="dialog"
              @click="openInstruction"
            >
              Подробная инструкция со скриншотами
            </UiButton>
          </template>
        </section>
        <details class="source-tip mt-4 rounded-control bg-action-pale p-4 md:hidden">
          <summary class="cursor-pointer font-semibold text-link">
            {{ provider === 'VK_COMMUNITY' ? 'Что настроить в VK' : 'Что настроить в Telegram' }}
          </summary>
          <p v-if="provider === 'VK_COMMUNITY'" class="mt-3 text-sm">
            Включите сообщения сообщества. Создайте ключ с правами «Сообщения сообщества» и
            «Управление сообществом». Включите Long Poll API 5.199, события message_new и
            message_reply.
          </p>
          <button
            v-else
            type="button"
            class="mt-3 min-h-11 text-left text-link underline"
            @click="openInstruction"
          >
            Подробная инструкция со скриншотами
          </button>
        </details>
      </form>
    </section>
    <UiAlert
      v-if="pending && !connection && !busy"
      tone="warning"
      title="Ответ подключения не получен"
      class="mt-4"
      >Проверьте состояние. Для повтора введите тот же ключ: будет использована прежняя
      команда.<UiButton variant="secondary" class="mt-3" :disabled="busy" @click="refresh"
        >Проверить состояние</UiButton
      ></UiAlert
    >
    <UiAlert v-if="full && !connection" tone="warning" title="Все слоты заняты" class="mt-4"
      >Освободите слот в «Интеграциях» или выберите другой тариф.</UiAlert
    >
    <UiAlert v-if="error" tone="danger" title="Не удалось проверить подключение" class="mt-4">{{
      error
    }}</UiAlert>
    <div
      class="onboarding-actions channel-actions flex flex-wrap justify-end gap-3"
      :class="{
        'channel-actions-single': ready || (connection && !repairAction && !checking),
        'channel-actions-replacement': replaceToken,
      }"
    >
      <UiButton
        variant="secondary"
        class="max-md:hidden"
        :disabled="busy"
        @click="router.push({ name: 'onboarding-services' })"
        >Назад</UiButton
      >
      <UiButton v-if="!ready" variant="secondary" :disabled="busy || comparing" @click="exit"
        >Подключу позже</UiButton
      >
      <UiButton v-if="ready" @click="exit">Перейти в Radar</UiButton>
      <UiButton v-else-if="allowed && repairAction && !failed" :loading="busy" @click="repair">{{
        replaceToken ? 'Сохранить и проверить' : 'Проверить снова'
      }}</UiButton>
      <UiButton v-else-if="allowed && checking && !failed" loading>Проверяем…</UiButton>
      <UiButton
        v-else-if="!connection"
        type="submit"
        form="onboarding-source-form"
        :loading="busy"
        :disabled="loading || failed || !allowed || full || !confirmedTariff || comparing"
        >Подключить</UiButton
      >
    </div>
    <TariffConditions
      :open="conditionsOpen"
      :invoker="tariffTrigger"
      v-bind="tariffConditionsData"
      :can-compare="canCompare"
      onboarding
      @close="conditionsOpen = false"
      @compare="compare"
    />
    <DialogRoot v-model:open="warningOpen">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-40 bg-[#202b3e]/32" />
        <DialogContent
          class="source-warning vnext fixed inset-0 z-50 flex flex-col bg-paper px-5 pt-4 pb-8 md:inset-auto md:top-1/2 md:left-1/2 md:w-[min(640px,calc(100%-48px))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[24px] md:p-8"
          :class="{ 'source-warning-vk': warningSource === 'VK' }"
          @close-auto-focus="returnToTariffTrigger"
          @escape-key-down="comparing && $event.preventDefault()"
          @interact-outside="comparing && $event.preventDefault()"
          @keydown.capture="keepTabInside"
        >
          <header class="flex items-center justify-between gap-3">
            <DialogTitle class="text-2xl leading-8 font-semibold">
              Вернуться без сохранения?
            </DialogTitle>
            <DialogClose
              class="source-warning-close flex size-11 shrink-0 items-center justify-center rounded-full border border-line"
              aria-label="Закрыть окно"
              :disabled="comparing"
              ><img :src="vnextCloseIcon" alt=""
            /></DialogClose>
          </header>
          <DialogDescription
            class="source-warning-description mt-4 flex-1 text-[15px] leading-[22px] text-secondary"
          >
            {{ warningText }}
          </DialogDescription>
          <div class="source-warning-actions mt-6 flex flex-wrap justify-between gap-2">
            <DialogClose as-child>
              <UiButton
                class="source-warning-action source-warning-stay"
                variant="ghost"
                :disabled="comparing"
              >
                Остаться
              </UiButton>
            </DialogClose>
            <UiButton
              class="source-warning-action source-warning-confirm"
              variant="danger"
              :loading="comparing"
              @click="confirmCompare"
            >
              Сбросить и вернуться
            </UiButton>
          </div>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <TelegramInstructionDialog
      v-if="instruction"
      v-model:open="instruction"
      adaptive
      overlay
      :return-focus="instructionReturn"
    />
  </div>
</template>

<style scoped>
.channel-intro {
  gap: 8px;
  margin-bottom: 16px;
}
.channel-intro :deep(> p) {
  font-size: 17px;
  line-height: 24px;
}
.source-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.source-tabs {
  width: 516px;
  max-width: 100%;
  flex-shrink: 0;
}
.source-quota {
  min-width: 0;
}
.source-field-clear {
  position: absolute;
  inset-block: 0;
  right: 0;
  display: grid;
  width: 44px;
  place-content: center;
  border-radius: var(--radius-field);
}
.source-key-help {
  font-size: 16px;
  line-height: 22px;
}
.source-form-heading h2 {
  min-width: 0;
  font-size: 20px;
  line-height: 26px;
}
.source-form-heading img {
  flex-shrink: 0;
}
@media (min-width: 768px) {
  .source-warning-vk {
    display: grid;
    align-content: start;
    width: min(544px, calc(100% - 48px));
    max-height: calc(100dvh - 32px);
    gap: 20px;
    padding: 24px 32px 28px;
    overflow-y: auto;
    box-shadow: 0 4px 8px rgb(60 88 125 / 5%);
  }
  .source-warning-vk header {
    gap: 8px;
  }
  .source-warning-vk .source-warning-close {
    border-color: #748298;
  }
  .source-warning-vk .source-warning-description {
    margin-top: 0;
    color: #46546c;
  }
  .source-warning-vk .source-warning-actions {
    flex-wrap: nowrap;
    margin-top: 0;
    justify-content: flex-end;
    gap: 12px;
  }
  .source-warning-vk .source-warning-stay {
    width: 97px;
    padding-inline: 0;
    border: 1px solid #748298;
    background-color: var(--color-paper);
    color: var(--color-ink);
  }
  .source-warning-vk .source-warning-stay:enabled:hover {
    background-color: var(--color-canvas);
  }
  .source-warning-vk .source-warning-confirm {
    width: 192px;
    padding-inline: 0;
    background-color: #9d293b;
  }
  .source-warning-vk .source-warning-confirm:enabled:hover {
    background-color: #842232;
  }
}
@media (min-width: 1024px) {
  .source-telegram-help {
    display: grid;
    grid-template-areas:
      'heading action'
      'steps steps';
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: 12px;
  }
  .source-telegram-help h3 {
    grid-area: heading;
    margin-bottom: 0;
    line-height: 22px;
  }
  .source-telegram-help dl {
    grid-area: steps;
  }
  .source-telegram-instruction {
    grid-area: action;
    height: 40px;
    margin-top: 0;
    padding-inline: 16px;
    border-color: transparent;
    background: transparent;
    color: var(--color-link);
  }
  .source-telegram-instruction:hover {
    text-decoration: underline;
  }
}
@media (max-width: 767px) {
  .source-warning-action {
    height: 40px;
    padding-inline: 16px;
  }
  .source-warning-confirm {
    margin-inline-start: auto;
    background-color: #9d293b;
  }
  .source-warning-confirm:enabled:hover {
    background-color: #842232;
  }
  .channel-intro {
    align-items: stretch;
    margin-bottom: 4px;
    text-align: left;
  }
  .channel-intro :deep(h1) {
    width: 100%;
    text-align: left;
  }
  .channel-intro :deep(> p) {
    display: none;
  }
  .source-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
  }
  .source-controls {
    margin-bottom: 12px;
  }
  .source-company,
  .source-quota {
    order: 0;
    font-size: 15px;
    line-height: 22px;
  }
  .source-tabs {
    order: 1;
    grid-column: 1 / -1;
    width: 100%;
    height: 52px;
    border-radius: 26px;
  }
  .source-tabs button {
    min-width: 0;
    padding-inline: 4px;
    font-size: 16px;
  }
  .source-status {
    border-color: transparent;
    border-radius: 16px;
    padding: 11px;
    font-size: 15px;
    line-height: 22px;
  }
  .source-status :deep(> div) {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr);
    gap: 4px 8px;
  }
  .source-status :deep(> div > div) {
    display: contents;
  }
  .source-status :deep(.ui-alert-title) {
    color: var(--color-ink);
    font-size: 17px;
    font-weight: 600;
  }
  .source-status :deep(.ui-alert-title + div) {
    grid-column: 1 / -1;
  }
  .source-card :deep(.ui-field) {
    gap: 6px;
  }
  .source-key-help {
    margin-top: 4px;
    font-size: 15px;
    line-height: 22px;
  }
  .source-tip {
    padding: 12px;
  }
  .source-tip summary {
    display: flex;
    min-height: 22px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    list-style: none;
  }
  .source-tip summary::-webkit-details-marker {
    display: none;
  }
  .source-tip summary::after {
    content: '';
    width: 7px;
    height: 7px;
    margin-right: 4px;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: rotate(45deg);
  }
  .source-tip[open] summary::after {
    transform: rotate(225deg);
  }
  .channel-actions {
    display: grid;
    grid-template-columns: minmax(0, 160px) minmax(0, 1fr);
    gap: 10px;
  }
  .channel-actions :deep(button) {
    min-width: 0;
    height: 40px;
    padding-inline: 10px;
    font-size: 15px;
  }
  .channel-actions.channel-actions-replacement {
    grid-template-columns: minmax(0, 146px) minmax(0, 1fr);
    gap: 8px;
  }
  .channel-actions.channel-actions-single {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 359px) {
  .source-company,
  .source-quota {
    font-size: 13px;
  }
  .source-tabs button {
    font-size: 14px;
  }
  .channel-actions :deep(button) {
    white-space: normal;
  }
  .channel-actions {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  }
}
</style>
