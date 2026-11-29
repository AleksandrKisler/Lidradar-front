<script setup lang="ts">
/**
 * Панель вердикта в рабочем пространстве.
 *
 * «Риск подтвердился» записывается сразу. «Ложное срабатывание» требует
 * причину и предупреждает о последствиях: активный риск закроется и уйдёт из
 * Radar, а причина «это не клиент» дополнительно закроет сделку как потерянную,
 * поэтому для активного риска запись идёт через подтверждение. Каскады
 * выполняет сервер; после ответа карточка перечитывается. Результат показывает,
 * действовало ли согласие организации на момент записи.
 */
import { RouterLink } from 'vue-router'
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/valibot'
import { describeError, isApiError } from '@/shared/api'
import {
  UiAlert,
  UiButton,
  UiDialog,
  UiErrorState,
  UiField,
  UiSelect,
  UiTextarea,
  type UiSelectOption,
} from '@/shared/ui'
import {
  FEEDBACK_REASONS,
  RISK_VERDICTS,
  feedbackReasonLabel,
  verdictLabel,
  type RiskFeedback,
  type RiskFeedbackReason,
  type RiskFeedbackRequest,
  type RiskVerdict,
} from '@/entities/risk'
import { FEEDBACK_NOTE_MAX_LENGTH, riskFeedbackSchema } from '../model/schema'
import { useRiskFeedback } from '../model/use-risk-feedback'

const props = defineProps<{ tenantId: string; riskId: string; isActive: boolean }>()
const emit = defineEmits<{ recorded: [feedback: RiskFeedback] }>()

const feedback = useRiskFeedback(
  () => props.tenantId,
  () => props.riskId,
)
const { scope, assessment, checking, accessError, readError, refresh } = feedback
const confirmOpen = ref(false)
const editing = ref(false)
const canEdit = computed(() => props.isActive && !!scope.value && !accessError.value)
const hasAssessmentContent = computed(
  () =>
    !!scope.value &&
    (!!assessment.value || checking.value || !!readError.value || !!accessError.value),
)
defineExpose({ hasAssessmentContent, hasSavedAssessment: computed(() => !!assessment.value) })

let scopeRevision = 0
let activeInstance = true
onScopeDispose(() => {
  activeInstance = false
})
watch(
  scope,
  () => {
    scopeRevision++
    editing.value = false
    confirmOpen.value = false
    feedback.reset()
    resetForm()
  },
  { flush: 'sync' },
)
watch(canEdit, (allowed) => {
  if (!allowed) confirmOpen.value = false
})

const verdictHints: Record<RiskVerdict, string> = {
  TRUE_POSITIVE: 'Ситуация была определена верно, даже если её уже решили.',
  FALSE_POSITIVE: 'Риска не было. Для закрытия потребуются причина и подтверждение.',
}
const reasonOptions: UiSelectOption[] = FEEDBACK_REASONS.map((value) => ({
  value,
  label: feedbackReasonLabel(value),
}))

const { defineField, handleSubmit, errors, resetForm, values } = useForm({
  validationSchema: toTypedSchema(riskFeedbackSchema),
  initialValues: { verdict: '', reason: '', note: '' },
})
const [verdict] = defineField('verdict')
const [reason] = defineField('reason')
const [note] = defineField('note')

const falsePositive = computed(() => values.verdict === 'FALSE_POSITIVE')
const closesRisk = computed(() => falsePositive.value && props.isActive)
const losesOpportunity = computed(() => falsePositive.value && values.reason === 'NOT_A_LEAD')

const submitLabel = computed(() =>
  closesRisk.value ? 'Записать и закрыть риск' : 'Записать оценку',
)

const errorView = computed(() =>
  feedback.error.value ? describeError(feedback.error.value) : null,
)
const traceId = computed(() =>
  isApiError(feedback.error.value) ? feedback.error.value.traceId : '',
)

function bodyFrom(formValues: {
  verdict: string
  reason: string
  note: string
}): RiskFeedbackRequest {
  const body: RiskFeedbackRequest = { verdict: formValues.verdict as RiskVerdict }
  if (body.verdict === 'FALSE_POSITIVE') body.reason = formValues.reason as RiskFeedbackReason
  if (formValues.note) body.note = formValues.note
  return body
}

async function send(body: RiskFeedbackRequest): Promise<void> {
  const origin = scope.value
  const revision = scopeRevision
  if (!canEdit.value) return
  const result = await feedback.submit(body)
  if (result && activeInstance && scope.value === origin && revision === scopeRevision) {
    editing.value = false
    confirmOpen.value = false
    emit('recorded', result)
  }
}

const onSubmit = handleSubmit(
  async (formValues) => {
    if (!canEdit.value) return
    if (closesRisk.value) {
      confirmOpen.value = true
      return
    }
    await send(bodyFrom(formValues))
  },
  async ({ evt }) => {
    const form = evt?.target
    await nextTick()
    if (form instanceof HTMLFormElement) {
      form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus()
    }
  },
)

async function confirmClose(): Promise<void> {
  await send(
    bodyFrom({
      verdict: values.verdict ?? '',
      reason: values.reason ?? '',
      note: values.note ?? '',
    }),
  )
}

function editAgain(): void {
  if (!canEdit.value) return
  editing.value = true
  feedback.reset()
  resetForm({ values: { verdict: '', reason: '', note: '' } })
}
</script>

<template>
  <p v-if="checking" class="text-sm text-muted" role="status">Загружаем сохранённую оценку…</p>
  <UiErrorState
    v-else-if="readError || accessError"
    :error="accessError ?? readError"
    :retryable="!accessError"
    :title="accessError ? undefined : 'Не удалось загрузить оценку'"
    @retry="refresh()"
  />
  <div v-if="assessment && (!editing || !isActive)" class="flex flex-col gap-3" role="status">
    <UiAlert tone="success" title="Оценка записана">
      {{ verdictLabel(assessment.verdict)
      }}<template v-if="assessment.reason"> · {{ feedbackReasonLabel(assessment.reason) }}</template
      >.
      <span class="mt-1 block text-xs">
        <template v-if="assessment.consentAtRecording">
          На момент записи действовало согласие на использование данных для обучения.
        </template>
        <template v-else>
          На момент записи согласие на использование данных для обучения не действовало.
          <RouterLink
            :to="{ name: 'settings-privacy' }"
            class="font-semibold text-brand-dark hover:underline"
          >
            О согласии
          </RouterLink>
        </template>
      </span>
    </UiAlert>
    <UiButton v-if="canEdit" variant="ghost" size="sm" @click="editAgain">Оценить ещё раз</UiButton>
  </div>

  <form
    v-else-if="canEdit && (editing || !checking)"
    class="grid gap-4 lg:grid-cols-2 lg:gap-x-6"
    novalidate
    @submit.prevent="onSubmit"
  >
    <fieldset class="flex flex-col gap-3 max-lg:mb-1">
      <legend class="sr-only">Что было на самом деле</legend>
      <label
        v-for="value in RISK_VERDICTS"
        :key="value"
        :class="[
          'flex cursor-pointer items-start gap-3 rounded-2xl border bg-canvas p-3',
          values.verdict === value ? 'border-brand ring-1 ring-brand' : 'border-transparent',
        ]"
      >
        <input
          v-model="verdict"
          type="radio"
          name="verdict"
          :value="value"
          :aria-invalid="errors.verdict ? true : undefined"
          :aria-describedby="errors.verdict ? 'risk-verdict-error' : undefined"
          class="size-5 shrink-0 accent-brand"
          :disabled="feedback.isPending.value"
        />
        <span class="flex flex-col gap-1 text-[15px] leading-[22px]">
          <span class="font-semibold text-ink">{{ verdictLabel(value) }}</span>
          <span class="text-muted">{{ verdictHints[value] }}</span>
        </span>
      </label>
      <p
        v-if="errors.verdict"
        id="risk-verdict-error"
        class="text-xs text-danger"
        aria-live="polite"
      >
        {{ errors.verdict }}
      </p>
    </fieldset>

    <div class="flex flex-col gap-4">
      <UiField
        v-if="falsePositive"
        v-slot="{ id, describedBy, invalid }"
        label="Почему сигнал ложный"
        label-style="compact"
        :error="errors.reason"
      >
        <UiSelect
          :id="id"
          v-model="reason"
          name="feedbackReason"
          :options="reasonOptions"
          placeholder="Выберите причину"
          :described-by="describedBy"
          :invalid="invalid"
          :disabled="feedback.isPending.value"
        />
      </UiField>

      <UiField
        v-slot="{ id, describedBy, invalid }"
        label="Комментарий"
        label-style="compact"
        :error="errors.note"
      >
        <UiTextarea
          :id="id"
          v-model="note"
          name="feedbackNote"
          class="h-[112px]"
          placeholder="Что поможет точнее определить ситуацию"
          :maxlength="FEEDBACK_NOTE_MAX_LENGTH"
          :described-by="describedBy"
          :invalid="invalid"
          :disabled="feedback.isPending.value"
        />
      </UiField>
      <p class="-mt-2 text-sm leading-5 text-muted">
        Для ложного срабатывания причина обязательна.
      </p>
    </div>

    <div class="flex flex-col gap-4 lg:col-span-2">
      <UiAlert v-if="closesRisk" tone="warning" title="Риск закроется">
        Активный риск получит статус «ложное срабатывание» и уйдёт из ленты Radar. История
        сохранится.
        <template v-if="losesOpportunity">
          Сделка по этому обращению будет закрыта как потерянная: клиент не был лидом.
        </template>
      </UiAlert>
      <UiAlert v-else-if="losesOpportunity" tone="warning" title="Сделка закроется">
        Причина «это не клиент» закроет сделку по этому обращению как потерянную.
      </UiAlert>

      <UiAlert v-if="errorView" tone="danger" :title="errorView.title" :trace-id="traceId">
        {{ errorView.description }}
      </UiAlert>

      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <p class="text-sm leading-5 text-muted">Подтверждение риска не закрывает его.</p>
        <!-- Без перехода цвета: смена варианта в движении мешает проверкам контраста. -->
        <UiButton
          type="submit"
          class="transition-none lg:w-auto"
          :variant="values.verdict ? 'primary' : 'secondary'"
          :disabled="!values.verdict"
          :loading="feedback.isPending.value"
        >
          {{ submitLabel }}
        </UiButton>
      </div>
    </div>

    <UiDialog
      v-model:open="confirmOpen"
      vnext
      title="Закрыть риск как ложное срабатывание?"
      :description="
        losesOpportunity
          ? 'Риск уйдёт из Radar, а сделка будет закрыта как потерянная. Запись нельзя отменить.'
          : 'Риск уйдёт из Radar. Запись нельзя отменить.'
      "
      :dismissible="!feedback.isPending.value"
    >
      <UiAlert v-if="errorView" tone="danger" :title="errorView.title" :trace-id="traceId">
        {{ errorView.description }}
      </UiAlert>
      <template #footer>
        <UiButton
          variant="secondary"
          :disabled="feedback.isPending.value"
          @click="confirmOpen = false"
        >
          Отмена
        </UiButton>
        <UiButton variant="danger" :loading="feedback.isPending.value" @click="confirmClose">
          Закрыть риск
        </UiButton>
      </template>
    </UiDialog>
  </form>
</template>
