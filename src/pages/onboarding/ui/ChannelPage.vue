<script setup lang="ts">
/** Шаг 5 V2. Ключи только в памяти поля до отправки; повтор VK использует repair того же ID. */
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { isApiError, isUnknownResult } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiChannelMark,
  UiErrorState,
  UiField,
  UiInput,
  UiPageIntro,
  UiPasswordInput,
  UiSelect,
  UiSpinner,
} from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useLocationsQuery } from '@/entities/location'
import {
  BOT_TOKEN_PATTERN,
  connectChannel,
  integrationKeys,
  repairVKConnection,
  useConnectionsQuery,
  type ConnectorProvider,
} from '@/entities/integration'
import { organizationKeys, useOrganizationQuery } from '@/entities/organization'
import { TelegramInstructionDialog } from '@/features/connect-channel'
import { tariffLabel, useOnboardingTariff } from '../model/tariff'
import { sourceFailure, sourceReady, sourceView } from '../model/source-state'
import vkLogo from './assets/vk.svg?no-inline'

const router = useRouter()
const session = useSessionStore()
const queryClient = useQueryClient()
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
const { current: tariff } = useOnboardingTariff(() => (allowed.value ? session.tenantId : null))
const provider = ref<'VK_COMMUNITY' | 'CONNECTED_BUSINESS_BOT'>('VK_COMMUNITY')
const drafts = reactive({
  VK_COMMUNITY: { name: '', locationId: '', token: '' },
  CONNECTED_BUSINESS_BOT: { name: '', locationId: '', token: '' },
})
const draft = computed(() => drafts[provider.value])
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
const instruction = ref(false)
const instructionTrigger = ref<HTMLButtonElement | null>(null)
const instructionReturn = () => instructionTrigger.value
const pageRoot = ref<HTMLElement | null>(null)
function openInstruction(event: MouseEvent): void {
  instructionTrigger.value = event.currentTarget as HTMLButtonElement
  instruction.value = true
}
const live = computed(() =>
  (connections.data.value ?? []).filter((item) => item.status !== 'DISCONNECTED'),
)
const connection = computed(
  () => live.value.find((item) => item.provider === provider.value) ?? null,
)
const vkConnection = computed(
  () => live.value.find((item) => item.provider === 'VK_COMMUNITY') ?? null,
)
const ready = computed(() => sourceReady(connection.value) && !connections.isError.value)
const view = computed(() => (connection.value ? sourceView(connection.value) : null))
const replaceToken = computed(
  () =>
    connection.value?.provider === 'VK_COMMUNITY' &&
    connection.value.vk?.nextAction === 'REPLACE_ACCESS_TOKEN',
)
const loading = computed(
  () => allowed.value && (connections.isPending.value || locations.isPending.value),
)
const failed = computed(() => connections.isError.value || locations.isError.value)
const full = computed(
  () =>
    tariff.data.value?.sourceLimit !== null &&
    tariff.data.value?.sourceLimit !== undefined &&
    tariff.data.value.sourceUsed >= tariff.data.value.sourceLimit,
)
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
let epoch = 0
onBeforeRouteLeave(() => !busy.value)
function clearTokens(): void {
  drafts.VK_COMMUNITY.token = ''
  drafts.CONNECTED_BUSINESS_BOT.token = ''
}
onBeforeUnmount(() => {
  epoch++
  clearTokens()
})
watch(
  () => `${session.user?.id ?? ''}|${session.tenantId ?? ''}`,
  () => {
    epoch++
    clearTokens()
    pending.value = null
    repairIntent.value = null
    error.value = null
    busy.value = false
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
  [() => organization.data.value?.name, options],
  () => {
    for (const [key, value] of Object.entries(drafts)) {
      if (!value.name && organization.data.value)
        value.name = `${organization.data.value.name} · ${key === 'VK_COMMUNITY' ? 'VK' : 'Telegram'}`
      if (!value.locationId && options.value.length === 1)
        value.locationId = options.value[0]!.value
    }
  },
  { immediate: true },
)
async function refresh(): Promise<void> {
  await Promise.all([connections.refetch(), locations.refetch(), tariff.refetch()])
}
async function publish(tenant: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: integrationKeys.list(tenant) }),
    queryClient.invalidateQueries({ queryKey: organizationKeys.onboarding(tenant) }),
    tariff.refetch(),
  ])
}
async function connect(): Promise<void> {
  if (
    busy.value ||
    !allowed.value ||
    !session.tenantId ||
    loading.value ||
    failed.value ||
    full.value ||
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
  clearTokens()
  try {
    await connectChannel(tenant, selected, {
      name: intent.name,
      locationId: intent.locationId,
      clientRequestId: intent.key,
      ...(selected === 'VK_COMMUNITY' ? { vk: { accessToken: token } } : { botToken: token }),
    })
    if (run !== epoch) return
    pending.value = null
    invalid.value = false
    await publish(tenant)
    if (run === epoch && provider.value === selected) {
      await nextTick()
      if (run === epoch && provider.value === selected)
        pageRoot.value
          ?.querySelector<HTMLElement>('[data-testid="source-connection-heading"]')
          ?.focus()
    }
  } catch (failure) {
    if (run !== epoch) return
    error.value = sourceFailure(isApiError(failure) ? failure.code : '')
    if (
      !isUnknownResult(failure) &&
      !(
        isApiError(failure) &&
        ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'].includes(failure.code)
      )
    )
      pending.value = null
    await refresh()
  } finally {
    if (run === epoch) busy.value = false
  }
}
async function repair(): Promise<void> {
  const item = connection.value
  if (busy.value || !allowed.value || !session.tenantId || !item?.vk) return
  if (replaceToken.value && !tokenValid.value) {
    invalid.value = true
    return
  }
  const run = epoch
  const tenant = session.tenantId
  busy.value = true
  error.value = null
  const token = draft.value.token.trim()
  const intent = repairIntent.value ?? {
    id: item.id,
    key: createUuid(),
    generation: item.vk.generation,
    replace: replaceToken.value,
  }
  repairIntent.value = intent
  clearTokens()
  try {
    await repairVKConnection(tenant, item.id, {
      expectedGeneration: intent.generation,
      clientRequestId: intent.key,
      ...(intent.replace ? { vk: { accessToken: token } } : {}),
    })
    if (run === epoch) {
      repairIntent.value = null
      await publish(tenant)
    }
  } catch (failure) {
    if (run !== epoch) return
    error.value = sourceFailure(isApiError(failure) ? failure.code : '')
    if (
      !isUnknownResult(failure) &&
      !(
        isApiError(failure) &&
        ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'].includes(failure.code)
      )
    )
      repairIntent.value = null
    await refresh()
  } finally {
    if (run === epoch) busy.value = false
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
      :description="`Выберите, откуда LidRadar будет получать переписку${organization.data.value ? ` студии ${organization.data.value.name}` : ''}.`"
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
        v-if="tariff.data.value"
        class="source-quota text-right text-sm font-semibold text-secondary"
      >
        {{
          tariff.data.value.assignment
            ? tariffLabel(tariff.data.value.assignment.tariffId)
            : 'Источники'
        }}
        · {{ tariff.data.value.sourceUsed }} из {{ tariff.data.value.sourceLimit ?? '—' }} слотов
      </p>
      <p v-else class="source-quota text-right text-sm text-secondary">
        {{ tariff.isError.value ? 'Не удалось проверить лимит' : 'Проверяем лимит…' }}
      </p>
    </div>
    <UiAlert
      v-if="provider === 'CONNECTED_BUSINESS_BOT' && vkConnection"
      class="mb-4"
      :tone="sourceReady(vkConnection) && !connections.isError.value ? 'success' : 'info'"
      :title="
        sourceReady(vkConnection) && !connections.isError.value
          ? 'VK подключён'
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
        <div class="mb-5 flex items-center gap-3">
          <img
            v-if="provider === 'VK_COMMUNITY'"
            :src="vkLogo"
            width="28"
            height="28"
            alt=""
          /><UiChannelMark v-else kind="telegram" />
          <div>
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
        <UiAlert :tone="view.tone" :title="view.title">{{ view.text }}</UiAlert>
        <UiField
          v-if="replaceToken"
          v-slot="{ id, describedBy, invalid: fieldInvalid }"
          label="Новый ключ сообщества"
          :error="invalid && !tokenValid ? 'Вставьте новый ключ сообщества.' : undefined"
          class="mt-4"
          ><UiPasswordInput
            :id="id"
            v-model="draft.token"
            indicator-only
            autocomplete="new-password"
            name="vkReplacementToken"
            :described-by="describedBy"
            :invalid="fieldInvalid"
            :disabled="busy"
        /></UiField>
        <UiButton
          v-if="provider === 'VK_COMMUNITY' && !ready"
          variant="secondary"
          class="mt-4"
          :loading="busy"
          @click="repair"
          >{{ replaceToken ? 'Проверить новый ключ' : 'Повторить проверку' }}</UiButton
        >
        <p class="mt-5 text-sm text-secondary">
          Управлять подключением можно в разделе «Настройки» → «Интеграции».
        </p>
      </template>
      <form v-else id="onboarding-source-form" novalidate @submit.prevent="connect">
        <div class="source-form-heading mb-4 flex items-center justify-between gap-3">
          <h2 class="text-xl font-semibold">
            <span class="md:hidden">{{
              provider === 'VK_COMMUNITY' ? 'Сообщество VK' : 'Telegram'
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
              ><UiInput
                :id="id"
                v-model="draft.name"
                :maxlength="200"
                :disabled="pending !== null"
                name="connectionName"
                :described-by="describedBy"
                :invalid="fieldInvalid"
            /></UiField>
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
            ><UiPasswordInput
              :id="id"
              v-model="draft.token"
              indicator-only
              autocomplete="new-password"
              :name="provider === 'VK_COMMUNITY' ? 'vkToken' : 'botToken'"
              :described-by="describedBy"
              :invalid="fieldInvalid"
              :disabled="busy"
          /></UiField>
        </fieldset>
        <p class="source-key-help mt-2 text-sm text-secondary">
          <span class="max-md:hidden">{{
            provider === 'VK_COMMUNITY'
              ? 'Ключ можно скопировать в разделе «Работа с API» → «Ключи доступа».'
              : 'Токен выдаёт @BotFather. Включите Secretary Mode и выберите бота в автоматизации чатов.'
          }}</span>
          <span class="md:hidden">{{
            provider === 'VK_COMMUNITY'
              ? 'VK → «Работа с API» → «Ключи доступа».'
              : 'Токен выдаёт @BotFather.'
          }}</span>
        </p>
        <section class="mt-5 rounded-control bg-action-pale p-4 max-md:hidden md:p-5">
          <h3 class="mb-3 text-base font-semibold">
            {{ provider === 'VK_COMMUNITY' ? 'Что настроить в VK' : 'Как подключить Telegram' }}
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
          <template v-else
            ><ol class="flex list-decimal flex-col gap-2 pl-5 text-base">
              <li>Создайте бота в @BotFather и получите токен.</li>
              <li>Включите Secretary Mode в настройках бота.</li>
              <li>
                В Telegram откройте «Настройки» → «Изм.» → «Автоматизация чатов» и выберите бота.
              </li>
              <li>Вставьте токен и нажмите «Подключить».</li>
            </ol>
            <button
              type="button"
              class="mt-3 min-h-11 text-left text-link underline"
              @click="openInstruction"
            >
              Подробная инструкция со скриншотами
            </button></template
          >
        </section>
        <details class="source-tip mt-4 rounded-control bg-action-pale p-4 md:hidden">
          <summary class="cursor-pointer font-semibold text-link">
            {{ provider === 'VK_COMMUNITY' ? 'Что настроить в VK' : 'Как подключить Telegram' }}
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
      v-if="pending && !connection"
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
      :class="ready || connection ? 'channel-actions-single' : ''"
    >
      <UiButton
        variant="secondary"
        class="max-md:hidden"
        :disabled="busy"
        @click="router.push({ name: 'onboarding-services' })"
        >Назад</UiButton
      >
      <UiButton v-if="!ready" variant="secondary" :disabled="busy" @click="exit"
        >Подключу позже</UiButton
      >
      <UiButton v-if="ready" @click="exit">Перейти в Radar</UiButton>
      <UiButton
        v-else-if="!connection"
        type="submit"
        form="onboarding-source-form"
        :loading="busy"
        :disabled="loading || failed || !allowed || full || !tariff.data.value"
        >Подключить</UiButton
      >
    </div>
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
@media (max-width: 767px) {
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
    grid-template-columns: 160px minmax(0, 1fr);
    gap: 10px;
  }
  .channel-actions :deep(button) {
    min-width: 0;
    height: 48px;
    padding-inline: 10px;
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
