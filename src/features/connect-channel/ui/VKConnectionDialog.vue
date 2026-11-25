<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { isApiError, isUnknownResult } from '@/shared/api'
import { createUuid } from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiField,
  UiInput,
  UiPasswordInput,
  UiSelect,
  vnextCloseIcon,
  vnextClearIcon,
} from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { organizationKeys } from '@/entities/organization'
import type { Location } from '@/entities/location'
import {
  connectChannel,
  repairVKConnection,
  integrationKeys,
  type ChannelConnection,
} from '@/entities/integration'
import { saveIntegrationDraft, type IntegrationDraft } from '../model/integration-draft'
import vkLogo from './assets/vk.svg?no-inline'
import limitAlert from './assets/limit-alert.svg?no-inline'
const props = defineProps<{
  tenantId: string
  locations: Location[]
  summary: string
  tariffName: string
  full: boolean
  reading?: boolean
  initialDraft?: IntegrationDraft | null
  connection?: ChannelConnection | null
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ refresh: [] }>()
const session = useSessionStore()
const router = useRouter()
const queryClient = useQueryClient()
const name = ref('')
const locationId = ref('')
const token = ref('')
const busy = ref(false)
const error = ref('')
const invalid = ref(false)
const limited = ref(false)
const accepted = ref(false)
const intent = ref<{ key: string; name: string; locationId: string; generation?: number } | null>(
  null,
)
const permitted = computed(
  () =>
    session.isAuthenticated &&
    session.tenantId === props.tenantId &&
    session.can('integration.manage'),
)
const options = computed(() =>
  props.locations.filter((x) => x.active).map((x) => ({ value: x.id, label: x.name })),
)
const replacing = computed(() => !!props.connection)
const title = computed(() =>
  replacing.value ? 'Заменить ключ сообщества VK' : 'Подключение сообщества VK',
)
const valid = computed(
  () =>
    !!name.value.trim() &&
    name.value.trim().length <= 200 &&
    options.value.some((x) => x.value === locationId.value) &&
    !!token.value.trim() &&
    token.value.trim().length <= 4096,
)
let epoch = 0
let opener: HTMLElement | null = null
function restoreFocus(event: Event) {
  event.preventDefault()
  if (permitted.value && opener?.isConnected) opener.focus({ preventScroll: true })
}
function reset() {
  epoch++
  token.value = ''
  error.value = ''
  invalid.value = false
  limited.value = false
  accepted.value = false
  intent.value = null
  busy.value = false
}
watch(
  open,
  (value) => {
    reset()
    if (value) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      name.value = props.connection?.name ?? props.initialDraft?.name ?? ''
      locationId.value =
        props.connection?.locationId ??
        props.initialDraft?.locationId ??
        options.value[0]?.value ??
        ''
    }
  },
  { flush: 'sync' },
)
watch(
  () =>
    JSON.stringify([
      props.tenantId,
      session.tenantId,
      session.user?.id,
      session.role,
      permitted.value,
    ]),
  () => {
    reset()
    name.value = ''
    locationId.value = ''
    open.value = false
  },
  { flush: 'sync' },
)
onBeforeUnmount(reset)
onBeforeRouteLeave(() => !busy.value)
async function publish(tenant: string) {
  await Promise.allSettled([
    queryClient.invalidateQueries({ queryKey: integrationKeys.list(tenant) }),
    queryClient.invalidateQueries({ queryKey: organizationKeys.onboarding(tenant) }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenant, 'tariff'] }),
  ])
  emit('refresh')
}
async function submit() {
  if (busy.value || !permitted.value || props.reading) return
  invalid.value = true
  // Лимит известен с сервера: ключ не нужен, новый источник не создаётся.
  if (!replacing.value && props.full) {
    limited.value = true
    token.value = ''
    return
  }
  if (!valid.value && !replacing.value) return
  if (replacing.value && !token.value.trim()) return
  const run = epoch
  const tenant = props.tenantId
  const item = props.connection
  const previous = intent.value
  if (previous && (previous.name !== name.value.trim() || previous.locationId !== locationId.value))
    return
  const command = previous ?? {
    key: createUuid(),
    name: name.value.trim(),
    locationId: locationId.value,
    ...(item?.vk ? { generation: item.vk.generation } : {}),
  }
  intent.value = command
  busy.value = true
  error.value = ''
  const accessToken = token.value.trim()
  token.value = ''
  try {
    if (item && command.generation !== undefined)
      await repairVKConnection(tenant, item.id, {
        clientRequestId: command.key,
        expectedGeneration: command.generation,
        vk: { accessToken },
      })
    else if (!item)
      await connectChannel(tenant, 'VK_COMMUNITY', {
        clientRequestId: command.key,
        name: command.name,
        locationId: command.locationId,
        vk: { accessToken },
      })
    else return
    if (run !== epoch) return
    intent.value = null
    accepted.value = true
    await publish(tenant)
  } catch (cause) {
    if (run !== epoch) return
    const code = isApiError(cause) ? cause.code : ''
    limited.value = ['SOURCE_SLOT_LIMIT_REACHED', 'TARIFF_SOURCE_LIMIT'].includes(code)
    error.value = limited.value
      ? ''
      : isUnknownResult(cause)
        ? 'Результат запроса неизвестен. Перечитываем состояние; проверьте список перед повтором.'
        : code === 'VK_CREDENTIALS_REJECTED'
          ? 'VK не принял ключ. Создайте новый ключ сообщества.'
          : code === 'VK_PERMISSIONS_REQUIRED'
            ? 'Проверьте права ключа: сообщения сообщества и управление сообществом.'
            : 'Не удалось завершить подключение. Проверьте настройки VK и повторите попытку.'
    if (
      !isUnknownResult(cause) &&
      !['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_KEY_EXPIRED'].includes(code)
    )
      intent.value = null
    await publish(tenant)
  } finally {
    if (run === epoch) busy.value = false
  }
}
function clearName(id: string) {
  if (busy.value || intent.value || replacing.value || !permitted.value) return
  name.value = ''
  document.getElementById(id)?.focus()
}
function close() {
  if (!busy.value) open.value = false
}
async function compare() {
  if (busy.value || !permitted.value) return
  token.value = ''
  saveIntegrationDraft(session, props.tenantId, { name: name.value, locationId: locationId.value })
  await router.push({ name: 'settings-tariff', query: { from: 'integrations' } })
}
function manage() {
  token.value = ''
  saveIntegrationDraft(session, props.tenantId, { name: name.value, locationId: locationId.value })
  close()
}
</script>
<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="vk-overlay" />
      <DialogContent
        class="vk-dialog vnext"
        :class="{ 'vk-dialog--limited': limited, 'vk-dialog--accepted': accepted }"
        :aria-describedby="undefined"
        @close-auto-focus="restoreFocus"
        @escape-key-down="busy && $event.preventDefault()"
        @interact-outside="busy && $event.preventDefault()"
      >
        <button class="vk-mobile-back" type="button" :disabled="busy" @click="close">
          ‹ Интеграции
        </button>
        <header class="vk-heading">
          <img :src="vkLogo" width="28" height="28" alt="" /><DialogTitle>{{ title }}</DialogTitle
          ><DialogClose :disabled="busy" class="vk-close" aria-label="Закрыть диалог"
            ><span class="grid size-5 place-items-center"><img :src="vnextCloseIcon" alt="" /></span
          ></DialogClose>
        </header>
        <DialogDescription v-if="accepted" class="vk-success" role="status"
          >{{ replacing ? 'Ключ передан на проверку' : 'Подключение сохранено' }}. Проверяем
          настройки и ждём первого ответа VK. Сообщения появятся после первого входящего или ответа
          сообщества.</DialogDescription
        >
        <template v-else-if="limited">
          <UiAlert tone="warning" title="Все слоты источников заняты"
            ><template #icon
              ><span class="vk-limit-icon"><img :src="limitAlert" alt="" /></span></template
            >К моменту отправки формы свободных слотов не осталось. Освободите слот в списке
            подключений или выберите другой тариф.</UiAlert
          >
          <dl class="vk-facts">
            <dt>Тариф</dt>
            <dd>{{ tariffName }}</dd>
            <dt>Лимит источников</dt>
            <dd>{{ summary.replace(`${tariffName} · Занято `, '') }}</dd>
            <dt>Новый источник</dt>
            <dd>Подключение не создано</dd>
          </dl>
        </template>
        <template v-else>
          <p class="vk-summary">
            {{ summary
            }}<template v-if="connection"
              ><br />Сообщество «{{ connection.vk?.communityName }}»</template
            >
          </p>
          <UiButton
            v-if="!replacing"
            variant="secondary"
            class="vk-compare"
            :disabled="busy"
            @click="compare"
            >Сравнить тарифы</UiButton
          >
          <form id="vk-connect-form" class="vk-fields" novalidate @submit.prevent="submit">
            <UiField
              v-if="!replacing"
              v-slot="{ id, describedBy, invalid: fieldInvalid }"
              label="Название подключения"
              :error="invalid && !name.trim() ? 'Укажите название подключения' : undefined"
              ><div class="vk-name">
                <UiInput
                  :id="id"
                  v-model="name"
                  class="block pr-12"
                  :maxlength="200"
                  :disabled="busy || !!intent"
                  :invalid="fieldInvalid"
                  :described-by="describedBy"
                /><button
                  v-if="name"
                  type="button"
                  class="vk-name-clear"
                  aria-label="Очистить название подключения"
                  :disabled="busy || !!intent"
                  @click="clearName(id)"
                >
                  <span class="grid size-5 place-items-center"
                    ><img :src="vnextClearIcon" alt=""
                  /></span>
                </button></div
            ></UiField>
            <UiField
              v-if="!replacing"
              v-slot="{ id, describedBy, invalid: fieldInvalid }"
              label="Точка"
              :error="
                invalid && !options.some((x) => x.value === locationId)
                  ? 'Выберите доступную точку'
                  : undefined
              "
              ><UiSelect
                :id="id"
                v-model="locationId"
                :options="options"
                :disabled="busy || !!intent"
                :invalid="fieldInvalid"
                :described-by="describedBy"
            /></UiField>
            <UiField
              v-slot="{ id, describedBy, invalid: fieldInvalid }"
              label="Ключ сообщества"
              :error="invalid && !token.trim() && !busy ? 'Введите ключ сообщества' : undefined"
              ><UiPasswordInput
                :id="id"
                v-model="token"
                name="vkToken"
                indicator-only
                autocomplete="new-password"
                :maxlength="4096"
                :disabled="busy"
                :invalid="fieldInvalid"
                :described-by="describedBy"
            /></UiField>
            <p>Ключ можно скопировать в разделе «Работа с API» → «Ключи доступа».</p>
          </form>
          <section class="vk-instruction" aria-label="Что настроить в VK">
            <h3>Что настроить в VK</h3>
            <dl>
              <dt>Сообщения</dt>
              <dd>Включите сообщения сообщества в разделе «Сообщения».</dd>
              <dt>Права ключа</dt>
              <dd>
                В разделе «Работа с API» создайте ключ с правами «Сообщения сообщества» и
                «Управление сообществом».
              </dd>
              <dt>Long Poll API</dt>
              <dd>
                Включите Long Poll API версии 5.199. Выберите события message_new (входящие
                сообщения) и message_reply (ответы сообщества).
              </dd>
            </dl>
          </section>
          <UiAlert v-if="error" tone="danger" title="Не удалось завершить операцию">{{
            error
          }}</UiAlert>
          <p v-if="reading" role="status">Перечитываем тариф и занятость источников…</p>
        </template>
        <footer class="vk-actions">
          <UiButton variant="secondary" :disabled="busy" @click="close">{{
            accepted || limited ? 'Закрыть' : 'Отмена'
          }}</UiButton>
          <template v-if="limited"
            ><UiButton variant="secondary" @click="compare">Сравнить тарифы</UiButton
            ><UiButton @click="manage">К подключениям</UiButton></template
          >
          <UiButton
            v-else-if="!accepted"
            form="vk-connect-form"
            type="submit"
            :loading="busy"
            :disabled="reading"
            >{{ replacing ? 'Заменить ключ' : 'Подключить' }}</UiButton
          >
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.vk-overlay {
  position: fixed;
  inset: 0;
  background: rgb(29 29 31 / 19%);
  z-index: 50;
}
.vk-dialog {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 51;
  width: 640px;
  max-width: calc(100vw - 40px);
  max-height: calc(100dvh - 40px);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 32px;
  background: var(--color-paper);
  border: 1px solid var(--color-line);
  border-radius: 24px;
  color: var(--color-ink);
  font-size: 15px;
  line-height: 22px;
}
.vk-heading {
  display: flex;
  align-items: center;
  gap: 12px;
}
.vk-heading h2 {
  flex: 1;
  font-size: 23px;
  line-height: 30px;
  font-weight: 600;
}
.vk-heading img {
  flex-shrink: 0;
}
.vk-close {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  flex-shrink: 0;
  border: 1px solid #748298;
  border-radius: 50%;
}
.vk-summary {
  color: var(--color-secondary);
}
.vk-compare {
  align-self: flex-start;
}
.vk-fields {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.vk-fields > p {
  margin-top: -10px;
}
.vk-instruction {
  padding: 20px;
  border-radius: 16px;
  background: var(--color-info-pale);
}
.vk-instruction h3 {
  font-weight: 600;
  margin-bottom: 12px;
}
.vk-instruction dl,
.vk-facts {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: 12px 16px;
}
.vk-instruction dt,
.vk-facts dt {
  font-weight: 600;
}
.vk-actions {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
}
.vk-actions :deep(button),
.vk-compare {
  font-size: 15px;
  font-weight: 600;
  border-radius: 20px;
}
.vk-mobile-back {
  display: none;
}
.vk-success {
  color: var(--color-success);
}
@media (max-width: 767px) {
  .vk-dialog {
    inset: 0;
    transform: none;
    width: 100%;
    height: 100dvh;
    max-height: none;
    max-width: none;
    border: 0;
    border-radius: 0;
    padding: 20px 16px;
    gap: 24px;
  }
  .vk-mobile-back {
    display: block;
    align-self: flex-start;
    min-height: 44px;
    color: var(--color-link);
    font-weight: 600;
  }
  .vk-close {
    display: none;
  }
  .vk-instruction dl {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .vk-instruction dd {
    margin-bottom: 4px;
  }
  .vk-actions {
    flex-direction: column-reverse;
    margin-top: auto;
  }
  .vk-actions :deep(button) {
    width: 100%;
  }
  .vk-instruction {
    padding: 16px;
  }
}
</style>

<style scoped>
.vk-dialog > * {
  flex-shrink: 0;
}
.vk-summary {
  color: #556176;
}
.vk-instruction {
  background: #edf4ff;
  font-size: 16px;
  line-height: 22px;
}
.vk-dialog :deep(.ui-button) {
  min-height: 46px;
  flex-shrink: 0;
}
.vk-dialog :deep(.ui-button.border) {
  border-color: #748298;
}
.vk-dialog :deep(.ui-input),
.vk-dialog :deep(select) {
  font-size: 15px;
  line-height: 22px;
}
.vk-heading h2 {
  font-size: 23px;
  line-height: 30px;
}
.vk-dialog :deep(.ui-field label) {
  font-size: 16px;
}
@media (max-width: 767px) {
  .vk-mobile-back {
    order: 1;
    margin-top: -12px;
  }
  .vk-heading {
    order: 2;
    align-items: flex-start;
  }
  .vk-summary {
    order: 3;
  }
  .vk-compare {
    order: 4;
    width: 100%;
    min-height: 44px;
  }
  .vk-fields {
    order: 5;
  }
  .vk-actions {
    order: 6;
    flex-direction: row;
    margin-top: 0;
    gap: 10px;
  }
  .vk-actions :deep(button:first-child) {
    width: 114px;
  }
  .vk-actions :deep(button:last-child) {
    flex: 1;
    width: auto;
  }
  .vk-instruction {
    order: 7;
  }
  .vk-dialog--limited .vk-actions,
  .vk-dialog--accepted .vk-actions {
    flex-direction: column;
    order: 6;
  }
  .vk-dialog--limited .vk-actions :deep(button),
  .vk-dialog--accepted .vk-actions :deep(button) {
    width: 100%;
  }
  .vk-facts {
    order: 5;
  }
  .vk-dialog :deep(.ui-alert) {
    order: 3;
  }
}
</style>

<style scoped>
.vk-limit-icon {
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>

<style scoped>
.vk-name {
  position: relative;
}
.vk-name-clear {
  position: absolute;
  top: 1px;
  right: 1px;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: #556176;
  border-radius: 18px;
}
.vk-name-clear:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
}
.vk-name-clear:disabled {
  opacity: 0.6;
}
</style>
