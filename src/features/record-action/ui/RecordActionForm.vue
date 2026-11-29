<script setup lang="ts">
/**
 * Форма «Записать действие».
 *
 * Отправка идемпотентна: при неизвестном результате (сеть, таймаут, ошибка
 * сервера) кнопка «Повторить» шлёт тот же запрос с тем же ключом; новый ключ
 * появляется после однозначного завершения прежней отправки. Успех и
 * повтор прежнего результата объявляются в live-области разными фразами.
 */
import { computed, nextTick, ref } from 'vue'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/valibot'
import { describeError, isApiError } from '@/shared/api'
import { UiAlert, UiButton, UiField, UiSelect, UiTextarea, type UiSelectOption } from '@/shared/ui'
import { MANUAL_ACTION_TYPES, actionTypeLabel, type Action, type ActionType } from '@/entities/risk'
import { NOTE_MAX_LENGTH, recordActionSchema } from '../model/schema'
import { useRecordAction } from '../model/use-record-action'

const props = defineProps<{ riskId: string; disabled?: boolean | undefined }>()
const emit = defineEmits<{ recorded: [action: Action] }>()

const record = useRecordAction(() => props.riskId)
const typeOptions: UiSelectOption[] = MANUAL_ACTION_TYPES.map((value) => ({
  value,
  label: actionTypeLabel(value),
}))

const { defineField, handleSubmit, errors, resetForm } = useForm({
  validationSchema: toTypedSchema(recordActionSchema),
  initialValues: { type: '', note: '' },
})
const [type] = defineField('type')
const [note] = defineField('note')

const errorView = computed(() =>
  record.status.value === 'error' && record.error.value ? describeError(record.error.value) : null,
)
const traceId = computed(() => (isApiError(record.error.value) ? record.error.value.traceId : ''))
const successText = computed(() => {
  if (record.status.value !== 'success' || !record.result.value) return null
  return record.result.value.replayed
    ? 'Это действие уже было записано ранее.'
    : 'Действие записано.'
})

function finish(result: { action: Action } | null): void {
  if (!result) return
  emit('recorded', result.action)
  resetForm({ values: { type: '', note: '' } })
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
  async (values) => {
    const draft = { type: values.type as ActionType, ...(values.note ? { note: values.note } : {}) }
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
        label="Что вы сделали"
        label-style="compact"
        :error="errors.type"
      >
        <UiSelect
          :id="id"
          v-model="type"
          name="actionType"
          :options="typeOptions"
          placeholder="Выберите действие"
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
          name="actionNote"
          class="h-[88px]"
          placeholder="Что сказали или отправили"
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
        Исходная отправка: {{ actionTypeLabel(record.draft.value.body.type) }}.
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
      :variant="type ? 'primary' : 'secondary'"
      block
      aria-describedby="action-hint"
      :disabled="disabled || commandLocked || !type"
      :loading="record.isPending.value"
    >
      Записать действие
    </UiButton>
    <p v-if="!disabled" id="action-hint" class="text-sm leading-5 text-muted">
      Только после выполненного действия.
    </p>
  </component>
</template>
