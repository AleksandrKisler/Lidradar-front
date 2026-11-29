<script setup lang="ts">
/**
 * Форма «Записать исход». Исход `PAID` не создаёт выручку: об этом форма
 * напоминает явно, подтверждение суммы — отдельное действие. Отправка
 * идемпотентна так же, как у действия.
 */
import { computed, nextTick, ref } from 'vue'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/valibot'
import { describeError, isApiError } from '@/shared/api'
import { UiAlert, UiButton, UiField, UiSelect, UiTextarea, type UiSelectOption } from '@/shared/ui'
import {
  OUTCOME_STATUSES,
  outcomeStatusLabel,
  type Outcome,
  type OutcomeStatus,
} from '@/entities/risk'
import { NOTE_MAX_LENGTH, recordOutcomeSchema } from '../model/schema'
import { useRecordOutcome } from '../model/use-record-outcome'

const props = defineProps<{
  riskId: string
  opportunityId: string
  disabled?: boolean | undefined
}>()
const emit = defineEmits<{ recorded: [outcome: Outcome] }>()

const record = useRecordOutcome(
  () => props.riskId,
  () => props.opportunityId,
)
const statusOptions: UiSelectOption[] = OUTCOME_STATUSES.map((value) => ({
  value,
  label: outcomeStatusLabel(value),
}))

const { defineField, handleSubmit, errors, resetForm, values } = useForm({
  validationSchema: toTypedSchema(recordOutcomeSchema),
  initialValues: { status: '', note: '' },
})
const [status] = defineField('status')
const [note] = defineField('note')

const paidHint = computed(() => values.status === 'PAID')
const errorView = computed(() =>
  record.status.value === 'error' && record.error.value ? describeError(record.error.value) : null,
)
const traceId = computed(() => (isApiError(record.error.value) ? record.error.value.traceId : ''))
const successText = computed(() => {
  if (record.status.value !== 'success' || !record.result.value) return null
  return record.result.value.replayed ? 'Этот исход уже был записан ранее.' : 'Исход записан.'
})

function finish(result: { outcome: Outcome } | null): void {
  if (!result) return
  emit('recorded', result.outcome)
  resetForm({ values: { status: '', note: '' } })
}

const isSubmitting = ref(false)
const commandLocked = computed(
  () =>
    isSubmitting.value ||
    record.isPending.value ||
    record.canRetry.value ||
    ['conflict', 'expired'].includes(record.draft.value?.state ?? ''),
)
const recoveryVisible = computed(() => record.status.value !== 'idle')
defineExpose({ recoveryVisible })

let invalidSubmit = false
const submit = handleSubmit(
  async (formValues) => {
    const draft = {
      status: formValues.status as OutcomeStatus,
      ...(formValues.note ? { note: formValues.note } : {}),
    }
    finish(await record.submit(draft))
  },
  () => {
    invalidSubmit = true
  },
)

async function onSubmit(event: Event) {
  if (props.disabled || isSubmitting.value) return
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
  finish(await record.retry())
}
</script>

<template>
  <component
    :is="disabled ? 'div' : 'form'"
    class="flex flex-col gap-4"
    novalidate
    @submit.prevent="onSubmit"
  >
    <template v-if="!disabled">
      <UiField
        v-slot="{ id, describedBy, invalid }"
        label="Чем ответил клиент"
        label-style="compact"
        :description="paidHint ? 'Оплата не считается выручкой: сумму подтверждают отдельно.' : ''"
        :error="errors.status"
      >
        <UiSelect
          :id="id"
          v-model="status"
          name="outcomeStatus"
          :options="statusOptions"
          placeholder="Выберите исход"
          :described-by="describedBy"
          :invalid="invalid"
          :disabled="disabled || commandLocked"
        />
      </UiField>
      <UiField
        v-slot="{ id, describedBy, invalid }"
        label="Заметка · необязательно"
        label-style="muted"
        description="После сохранения заметку нельзя повторно прочитать в карточке"
        :error="errors.note"
      >
        <UiTextarea
          :id="id"
          v-model="note"
          name="outcomeNote"
          class="h-[88px]"
          placeholder="Уточните реакцию клиента"
          :maxlength="NOTE_MAX_LENGTH"
          :described-by="describedBy"
          :invalid="invalid"
          :disabled="disabled || commandLocked"
        />
      </UiField>
    </template>

    <UiAlert v-if="successText" tone="success">{{ successText }}</UiAlert>
    <UiAlert v-if="errorView" tone="danger" :title="errorView.title" :trace-id="traceId">
      {{ errorView.description }}
    </UiAlert>
    <UiAlert v-if="record.canRetry.value" tone="warning" title="Результат неизвестен">
      Ответ сервера не получен. Повторите отправку — запись не задвоится.
      <p v-if="record.draft.value" class="mt-2">
        Исходная отправка: {{ outcomeStatusLabel(record.draft.value.body.status) }}.
        {{ record.draft.value.body.note }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UiButton size="sm" :loading="record.isPending.value" @click="retry">
          Повторить отправку
        </UiButton>
      </div>
    </UiAlert>

    <UiButton
      v-if="!disabled"
      type="submit"
      variant="secondary"
      block
      aria-describedby="outcome-hint"
      :disabled="disabled || commandLocked || !status"
      :loading="record.isPending.value"
    >
      Записать исход
    </UiButton>
    <p v-if="!disabled" id="outcome-hint" class="text-sm leading-5 text-muted">
      После реакции клиента на ваше действие.
    </p>
  </component>
</template>
