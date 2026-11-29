<script setup lang="ts">
/**
 * Диалог «Подтвердить оплату» (макет 13).
 *
 * Создаёт одно неизменяемое событие выручки и одну атрибуцию. Сумма и
 * валюта вводятся явно, связь с риском выбирается из трёх вариантов; для
 * «возвращённой выручки» подставляется цепочка риск → действие → исход из
 * снимка карточки. Ключ идемпотентности создаётся до первого запроса, при
 * неизвестном результате повтор идёт тем же ключом, а пока запрос выполняется,
 * диалог нельзя закрыть. Конфликт атрибуции требует сверки: владельцу с правом
 * аналитики — через существующую аналитику, менеджеру — через владельца.
 */
import { computed, nextTick, ref, useId, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/valibot'
import { describeError, isApiError } from '@/shared/api'
import { formatDateTime, formatMoney, parseAmount, useMediaQuery } from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiDialog,
  UiField,
  UiInput,
  UiSelect,
  type UiSelectOption,
} from '@/shared/ui'
import { CURRENCY_OPTIONS } from '@/entities/organization'
import { useSessionStore } from '@/entities/session'
import {
  ATTRIBUTION_TYPES,
  attributionDescription,
  attributionLabel,
  type AttributionType,
  type ConfirmRevenueRequest,
  type RevenueConfirmation,
} from '@/entities/revenue'
import { hasRecoveredEvidence, type RevenueEvidence } from '../model/evidence'
import { confirmRevenueSchema } from '../model/schema'
import { useConfirmRevenue } from '../model/use-confirm-revenue'

const props = defineProps<{ evidence: RevenueEvidence }>()
const emit = defineEmits<{ confirmed: [confirmation: RevenueConfirmation] }>()
const open = defineModel<boolean>('open', { default: false })

const record = useConfirmRevenue(
  () => props.evidence.riskId,
  () => props.evidence.opportunityId,
)

const evidenceComplete = computed(() => hasRecoveredEvidence(props.evidence))

function defaults() {
  return {
    amount: props.evidence.suggestedAmount ?? '',
    currency: props.evidence.currency,
    attributionType: '',
    actionId: props.evidence.actions[0]?.id ?? '',
    confirmed: false,
  }
}

const { defineField, handleSubmit, errors, resetForm, values } = useForm({
  validationSchema: toTypedSchema(confirmRevenueSchema),
  initialValues: defaults(),
})
const [amount] = defineField('amount')
const [currency] = defineField('currency')
const [attributionType] = defineField('attributionType')
const [actionId] = defineField('actionId')
const [confirmed] = defineField('confirmed')

const currencyOptions = computed<UiSelectOption[]>(() =>
  CURRENCY_OPTIONS.some((option) => option.value === props.evidence.currency)
    ? CURRENCY_OPTIONS
    : [{ value: props.evidence.currency, label: props.evidence.currency }, ...CURRENCY_OPTIONS],
)
const actionOptions = computed<UiSelectOption[]>(() =>
  props.evidence.actions.map((action) => ({
    value: action.id,
    label: `${action.label} · ${formatDateTime(action.createdAt, props.evidence.timeZone)}`,
  })),
)
const selectedAction = computed(
  () => props.evidence.actions.find((action) => action.id === values.actionId) ?? null,
)

const parsedAmount = computed(() => parseAmount(values.amount ?? ''))
const submitLabel = computed(() => {
  const formatted = parsedAmount.value
    ? formatMoney(parsedAmount.value, values.currency ?? '')
    : null
  return formatted ? `Подтвердить ${formatted}` : 'Подтвердить оплату'
})

const session = useSessionStore()
// Менеджер аналитику не читает: ссылка ведёт только туда, где раздел доступен.
const canOpenAnalytics = computed(() => session.can('analytics.read'))

const mobile = useMediaQuery('(max-width: 767px)')
const attributionErrorId = useId()
const confirmedErrorId = useId()
const stoppedCode = computed(() =>
  record.draft.value?.state === 'stopped' ? record.draft.value.reason : null,
)
const reviewing = ref(false)
const stoppedTitle = computed(() => {
  switch (stoppedCode.value) {
    case 'RECOVERED_ALREADY_ATTRIBUTED':
      return 'По сделке уже есть возвращённая выручка'
    case 'IDEMPOTENCY_KEY_EXPIRED':
      return 'Срок безопасного повтора истёк'
    case 'IDEMPOTENCY_CONFLICT':
      return 'Данные отправки отличаются'
    default:
      return null
  }
})
const submittedPayment = computed(() => {
  const body = record.draft.value?.body
  if (!body) return null
  return {
    amount: formatMoney(body.amount, body.currency) ?? `${body.amount} ${body.currency}`,
    attribution: attributionLabel(body.attributionType),
  }
})
const errorView = computed(() => {
  if (record.status.value !== 'error' || !record.error.value) return null
  if (
    stoppedCode.value &&
    isApiError(record.error.value) &&
    record.error.value.code === stoppedCode.value
  ) {
    return null
  }
  if (isApiError(record.error.value) && record.error.value.code === 'INVALID_ARGUMENT') {
    return {
      title: 'Подтверждение не принято',
      description:
        'Проверьте сумму и связь с риском: действие и исход должны относиться к этой сделке и быть не старше 30 дней.',
    }
  }
  return describeError(record.error.value)
})
const traceId = computed(() => (isApiError(record.error.value) ? record.error.value.traceId : ''))

const success = computed(() => {
  if (record.status.value !== 'success' || !record.result.value) return null
  const { confirmation, replayed } = record.result.value
  return {
    replayed,
    amount:
      formatMoney(confirmation.revenue.amount, confirmation.revenue.currency) ??
      `${confirmation.revenue.amount} ${confirmation.revenue.currency}`,
    unknown: confirmation.attribution.type === 'UNKNOWN',
    attribution: attributionLabel(confirmation.attribution.type),
  }
})

const dialogTitle = computed(() =>
  success.value
    ? 'Подтверждение оплаты'
    : stoppedTitle.value
      ? 'Сверка оплаты'
      : 'Подтвердить оплату',
)
const showPaymentResult = computed(() => !!success.value || !!stoppedTitle.value)
const paymentContext = computed(
  () =>
    [props.evidence.contactName?.trim(), props.evidence.serviceName?.trim()]
      .filter(Boolean)
      .join(' · ') || `Сделка ${props.evidence.opportunityId}`,
)
const resultBody = ref<HTMLElement | null>(null)
const paymentForm = ref<HTMLFormElement | null>(null)

watch(dialogTitle, async () => {
  if (!open.value) return
  await nextTick()
  if (!open.value) return
  if (resultBody.value) resultBody.value.focus({ preventScroll: true })
  else paymentForm.value?.querySelector<HTMLElement>('[name="amount"]')?.focus()
})

/** Тело запроса из проверенных значений: идентификаторы цепочки — только для RECOVERED. */
function bodyFrom(formValues: {
  amount: string
  currency: string
  attributionType: string
  actionId: string
}): ConfirmRevenueRequest {
  const body: ConfirmRevenueRequest = {
    amount: parseAmount(formValues.amount) ?? formValues.amount,
    currency: formValues.currency.toUpperCase(),
    attributionType: formValues.attributionType as AttributionType,
  }
  if (body.attributionType === 'RECOVERED' && props.evidence.outcome) {
    body.riskId = props.evidence.riskId
    body.actionId = formValues.actionId
    body.outcomeId = props.evidence.outcome.id
  }
  return body
}

const isSubmitting = ref(false)
const commandLocked = computed(
  () =>
    isSubmitting.value ||
    record.isPending.value ||
    record.commandBlocked.value ||
    !!record.draft.value,
)
let invalidSubmit = false
const submit = handleSubmit(
  async (formValues) => {
    const result = await record.submit(bodyFrom(formValues))
    if (result) emit('confirmed', result.confirmation)
  },
  () => {
    invalidSubmit = true
  },
)

async function onSubmit(event: Event) {
  if (commandLocked.value) return
  const form = event.target
  invalidSubmit = false
  isSubmitting.value = true
  try {
    await submit(event)
  } finally {
    isSubmitting.value = false
  }
  if (invalidSubmit && form instanceof HTMLFormElement) {
    await nextTick()
    form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus()
  }
}

async function retry(): Promise<void> {
  const result = await record.retry()
  if (result) emit('confirmed', result.confirmation)
}

function finish(): void {
  open.value = false
}

async function completeReview(accounted: boolean) {
  if (!(await record.reconcile())) return
  reviewing.value = false
  resetForm({ values: defaults() })
  if (accounted) finish()
}

watch(open, () => {
  reviewing.value = false
  record.reset()
  resetForm({ values: defaults() })
})
watch(stoppedCode, () => {
  reviewing.value = false
})

// Снимок карточки обновился (записано действие или исход): подсказки формы
// следуют за ним, пока диалог закрыт.
watch(
  () => props.evidence,
  () => {
    if (!open.value) resetForm({ values: defaults() })
  },
  { deep: true },
)
</script>

<template>
  <UiDialog
    v-model:open="open"
    vnext
    :title="dialogTitle"
    :description="
      showPaymentResult
        ? paymentContext
        : 'Укажите деньги, которые действительно получены. Запись сохранится в истории подтверждений.'
    "
    size="lg"
    :payment-result="showPaymentResult"
    :dismissible="!isSubmitting && !record.isPending.value"
  >
    <div v-if="success" ref="resultBody" tabindex="-1" class="flex flex-1 flex-col outline-none">
      <UiAlert
        tone="success"
        icon="check"
        title="Оплата подтверждена"
        class="payment-result-notice"
      >
        {{ success.amount }} · {{ success.attribution }}.
        <template v-if="success.unknown">
          Сумма учтена в подтверждённых оплатах. Возвращённая выручка не изменилась.
        </template>
        <template v-if="success.replayed"> Это подтверждение уже было сохранено ранее.</template>
      </UiAlert>
      <div class="mt-auto flex justify-end pt-4 md:pt-0">
        <UiButton class="w-full md:w-auto md:min-w-[132px]" @click="finish">Готово</UiButton>
      </div>
    </div>

    <div
      v-else-if="stoppedTitle"
      ref="resultBody"
      tabindex="-1"
      class="flex flex-1 flex-col outline-none"
    >
      <p v-if="submittedPayment" class="-mt-2 mb-3 break-words text-sm leading-5 text-secondary">
        {{ submittedPayment.amount }} · {{ submittedPayment.attribution }}
      </p>
      <UiAlert
        tone="danger"
        :title="stoppedTitle"
        :trace-id="traceId"
        class="payment-result-notice"
      >
        <template v-if="canOpenAnalytics">
          <template v-if="mobile"
            >В меню откройте «Аналитика» → «Оплаты» и сверьте сделку и сумму.</template
          >
          <template v-else>Сверьте сделку и сумму в разделе «Аналитика» → «Оплаты».</template>
        </template>
        <template v-else>Попросите владельца организации сверить эту сделку и сумму.</template>
        Если подтверждено, что оплата не учтена, отправьте новое подтверждение после сверки.
      </UiAlert>
      <UiAlert
        v-if="errorView"
        tone="danger"
        :title="errorView.title"
        :trace-id="traceId"
        class="mt-3"
      >
        {{ errorView.description }}
      </UiAlert>
      <UiButton
        v-if="!reviewing && !record.commandBlocked.value"
        class="mt-3 self-start"
        variant="secondary"
        size="sm"
        :disabled="record.isPending.value"
        @click="reviewing = true"
      >
        Указать результат сверки
      </UiButton>
      <div v-if="reviewing && !record.commandBlocked.value" class="mt-3 grid gap-3 text-sm">
        <p>
          Выберите результат, только если установлено, что запись относится именно к этой оплате,
          или подтверждено её отсутствие. Если результат неизвестен, закройте сверку.
        </p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            variant="secondary"
            size="sm"
            :disabled="record.isPending.value"
            @click="completeReview(true)"
          >
            Оплата уже учтена
          </UiButton>
          <UiButton
            variant="secondary"
            size="sm"
            class="h-auto min-h-9 whitespace-normal"
            :disabled="record.isPending.value"
            @click="completeReview(false)"
          >
            Оплата получена и ещё не учтена
          </UiButton>
        </div>
      </div>
      <div class="mt-auto flex flex-wrap justify-end gap-2 pt-4 md:pt-5">
        <UiButton variant="secondary" :disabled="record.isPending.value" @click="finish"
          >Закрыть</UiButton
        >
        <RouterLink
          v-if="canOpenAnalytics && !mobile"
          :to="{ name: 'analytics', query: { tab: 'payments' } }"
          class="inline-flex h-input min-w-[240px] items-center justify-center rounded-button bg-brand px-6 text-field leading-5 font-medium text-white hover:bg-brand-dark"
        >
          К оплатам
        </RouterLink>
      </div>
    </div>

    <form
      v-else
      ref="paymentForm"
      class="flex flex-col gap-5"
      novalidate
      @submit.prevent="onSubmit"
    >
      <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
        <UiField v-slot="{ id, describedBy, invalid }" label="Сумма оплаты" :error="errors.amount">
          <UiInput
            :id="id"
            v-model="amount"
            name="amount"
            inputmode="decimal"
            placeholder="0,00"
            :described-by="describedBy"
            :invalid="invalid"
            :disabled="commandLocked"
          />
        </UiField>
        <UiField v-slot="{ id, describedBy, invalid }" label="Валюта" :error="errors.currency">
          <UiSelect
            :id="id"
            v-model="currency"
            name="currency"
            :options="currencyOptions"
            :described-by="describedBy"
            :invalid="invalid"
            :disabled="commandLocked"
          />
        </UiField>
      </div>

      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 text-sm font-semibold text-ink">Связь с работой над риском</legend>
        <label
          v-for="type in ATTRIBUTION_TYPES"
          :key="type"
          :class="[
            'flex cursor-pointer gap-3 rounded-control border px-4 py-3',
            // Выбранная карточка остаётся на белом фоне: серый текст пояснений
            // на бледно-фиолетовом не дотягивает до контраста 4.5:1.
            values.attributionType === type ? 'border-brand ring-1 ring-brand' : 'border-line',
            type === 'RECOVERED' && !evidenceComplete ? 'cursor-not-allowed opacity-70' : '',
          ]"
        >
          <input
            v-model="attributionType"
            type="radio"
            name="attributionType"
            :value="type"
            :aria-invalid="errors.attributionType ? true : undefined"
            :aria-describedby="errors.attributionType ? attributionErrorId : undefined"
            class="mt-1 size-4 shrink-0 accent-brand"
            :disabled="commandLocked || (type === 'RECOVERED' && !evidenceComplete)"
          />
          <span class="flex flex-col gap-1 text-sm">
            <span class="font-semibold text-ink">{{ attributionLabel(type) }}</span>
            <span class="text-muted">{{ attributionDescription(type) }}</span>
            <span
              v-if="type === 'RECOVERED' && evidenceComplete && selectedAction"
              class="text-muted"
            >
              Связь: риск → {{ selectedAction.label.toLowerCase() }} → исход «{{
                evidence.outcome?.label
              }}».
            </span>
            <span v-else-if="type === 'RECOVERED' && !evidenceComplete" class="text-muted">
              Сначала запишите действие и исход по этому риску.
            </span>
          </span>
        </label>
        <p
          v-if="errors.attributionType"
          :id="attributionErrorId"
          class="text-xs text-danger"
          aria-live="polite"
        >
          {{ errors.attributionType }}
        </p>
      </fieldset>

      <UiField
        v-if="values.attributionType === 'RECOVERED' && evidence.actions.length > 1"
        v-slot="{ id, describedBy, invalid }"
        label="После какого действия клиент оплатил"
        :error="errors.actionId"
      >
        <UiSelect
          :id="id"
          v-model="actionId"
          name="actionId"
          :options="actionOptions"
          :described-by="describedBy"
          :invalid="invalid"
          :disabled="commandLocked"
        />
      </UiField>

      <div class="flex flex-col gap-1">
        <label class="flex items-center gap-2 text-sm text-ink">
          <input
            v-model="confirmed"
            type="checkbox"
            name="confirmed"
            :aria-invalid="errors.confirmed ? true : undefined"
            :aria-describedby="errors.confirmed ? confirmedErrorId : undefined"
            class="size-4 accent-brand"
            :disabled="commandLocked"
          />
          Я подтверждаю, что оплата получена
        </label>
        <p class="text-xs text-muted">Подтверждение будет сохранено один раз.</p>
        <p
          v-if="errors.confirmed"
          :id="confirmedErrorId"
          class="text-xs text-danger"
          aria-live="polite"
        >
          {{ errors.confirmed }}
        </p>
      </div>

      <UiAlert v-if="errorView" tone="danger" :title="errorView.title" :trace-id="traceId">
        {{ errorView.description }}
      </UiAlert>
      <UiAlert v-if="record.canRetry.value" tone="warning" title="Результат неизвестен">
        <p class="break-all">Сделка {{ evidence.opportunityId }}</p>
        <p v-if="submittedPayment">
          {{ submittedPayment.amount }} · {{ submittedPayment.attribution }}
        </p>
        Повтор отправит исходные данные с прежним ключом.
        <div class="mt-3 flex flex-wrap gap-2">
          <UiButton size="sm" :loading="record.isPending.value" @click="retry">
            Повторить отправку
          </UiButton>
        </div>
      </UiAlert>

      <div class="flex flex-wrap justify-end gap-3">
        <UiButton
          variant="secondary"
          :disabled="isSubmitting || record.isPending.value"
          @click="finish"
        >
          {{ record.draft.value ? 'Закрыть' : 'Отмена' }}
        </UiButton>
        <UiButton type="submit" :disabled="commandLocked" :loading="record.isPending.value">
          {{ submitLabel }}
        </UiButton>
      </div>
    </form>
  </UiDialog>
</template>

<style scoped>
.payment-result-notice {
  padding: 16px;
  border: 0;
  border-radius: 16px;
  font-size: 16px;
  line-height: 22px;
}
.payment-result-notice :deep(.ui-alert-title) {
  font-weight: 600;
}
</style>
