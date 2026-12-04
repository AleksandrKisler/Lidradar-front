<script setup lang="ts">
/** One field/validation pipeline for onboarding and the settings dialog. */
import { computed, nextTick, onBeforeUnmount, reactive, ref, useTemplateRef, watch } from 'vue'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/valibot'
import { describeError, isApiError, isUnknownResult } from '@/shared/api'
import { formatAmount, parseAmount } from '@/shared/lib'
import {
  UiAlert,
  UiButton,
  UiField,
  UiGlyph,
  UiInput,
  UiIcon,
  UiSelect,
  type UiSelectOption,
} from '@/shared/ui'
import {
  UNKNOWN_PRICE,
  SERVICE_NAME_MAX_LENGTH,
  formatPriceRange,
  useServicesQuery,
  type ServiceCatalogItem,
} from '@/entities/service'
import { CURRENCY_OPTIONS, CURRENCY_CODE_OPTIONS } from '@/entities/organization'
import type { Location } from '@/entities/location'
import { serviceSchema, type ServiceValues } from '../model/schema'
import { importConflictServiceId, useServiceCommands } from '../model/use-services-commands'
import serviceChevron from './assets/service-chevron.svg?no-inline'

const props = defineProps<{
  tenantId: string
  service: ServiceCatalogItem | null
  locations: Location[]
  defaultCurrency: string
  submitLabel?: string | undefined
  wizard?: boolean | undefined
  dialog?: boolean | undefined
  formId?: string | undefined
  operationKey?: number | undefined
  draft?: ServiceValues | undefined
  wizardUnavailable?: boolean
  wizardEmptyCatalog?: boolean
  wizardContextCurrent?: (() => boolean) | undefined
}>()
const emit = defineEmits<{
  saved: [service: ServiceCatalogItem, operationKey?: number]
  cancel: []
  draft: [values: ServiceValues]
  busy: [busy: boolean, operationKey?: number]
  failed: [error: unknown, operationKey?: number]
}>()
const commands = useServiceCommands(() => props.tenantId)
const locationOptions = computed<UiSelectOption[]>(() => [
  { value: '', label: 'Все точки' },
  ...props.locations.map((location) => ({
    value: location.id,
    label: location.active ? location.name : `${location.name} (неактивна)`,
  })),
])
const currencyOptions = computed(() => (props.dialog ? CURRENCY_CODE_OPTIONS : CURRENCY_OPTIONS))
const { defineField, handleSubmit, errors, resetForm, values } = useForm({
  validationSchema: toTypedSchema(serviceSchema),
  initialValues: props.draft ?? {
    name: props.service?.name ?? '',
    locationId: props.service?.locationId ?? '',
    priceFrom:
      (props.dialog ? formatAmount(props.service?.priceFrom) : props.service?.priceFrom) ?? '',
    priceTo: (props.dialog ? formatAmount(props.service?.priceTo) : props.service?.priceTo) ?? '',
    currency: props.service?.currency ?? props.defaultCurrency,
  },
})
watch(values, () => emit('draft', { ...values } as ServiceValues), { deep: true, flush: 'sync' })
const fields = reactive([
  {
    key: 'name' as const,
    label: 'Название услуги',
    name: 'serviceName',
    value: defineField('name')[0],
  },
  {
    key: 'locationId' as const,
    label: 'Точка',
    name: 'serviceLocation',
    value: defineField('locationId')[0],
  },
  {
    key: 'priceFrom' as const,
    label: 'Цена от',
    name: 'priceFrom',
    value: defineField('priceFrom')[0],
  },
  { key: 'priceTo' as const, label: 'Цена до', name: 'priceTo', value: defineField('priceTo')[0] },
  {
    key: 'currency' as const,
    label: 'Валюта',
    name: 'serviceCurrency',
    value: defineField('currency')[0],
  },
])
const wizardErrorField = computed(() => fields.find((field) => errors.value[field.key]))
const wizardError = computed(() => {
  const field = wizardErrorField.value
  return props.wizard && field ? errors.value[field.key] : undefined
})
const rangeError = computed(() =>
  Boolean(errors.value.priceTo && parseAmount(values.priceTo ?? '')),
)
const errorView = computed(() =>
  commands.error.value ? describeError(commands.error.value) : null,
)
const conflictId = computed(() => importConflictServiceId(commands.error.value))
const catalog = useServicesQuery(() => (conflictId.value ? props.tenantId : null))
const conflictItem = computed(() =>
  catalog.data.value?.find((item) => item.id === conflictId.value),
)
const viewingConflictItem = ref(false)
const conflictHeading = useTemplateRef('conflictHeading')
watch(
  () => [props.tenantId, props.operationKey, props.service?.id],
  () => {
    viewingConflictItem.value = false
    commands.reset()
  },
)
async function openConflictItem() {
  viewingConflictItem.value = true
  await nextTick()
  conflictHeading.value?.focus()
}
async function returnToForm() {
  viewingConflictItem.value = false
  commands.reset()
  await restoreFocus()
}
const traceId = computed(() =>
  isApiError(commands.error.value) ? commands.error.value.traceId : '',
)
const uncertainCreate = computed(
  () =>
    props.dialog &&
    !props.service &&
    Boolean(commands.error.value) &&
    isUnknownResult(commands.error.value),
)
const showMutedAdd = computed(
  () =>
    props.wizard &&
    props.wizardEmptyCatalog &&
    !values.name?.trim() &&
    !values.priceFrom &&
    !values.priceTo,
)
const isSubmitting = ref(false)
watch(isSubmitting, (busy) => emit('busy', busy, props.operationKey), { flush: 'sync' })
const formEl = useTemplateRef<HTMLFormElement>('formEl')
let mounted = true
onBeforeUnmount(() => {
  mounted = false
})
let command = {
  tenantId: '',
  serviceId: undefined as string | undefined,
  operationKey: undefined as number | undefined,
  wizardContextCurrent: undefined as (() => boolean) | undefined,
}
const submit = handleSubmit(async (values) => {
  const context = command
  const current = () =>
    mounted &&
    props.tenantId === context.tenantId &&
    props.service?.id === context.serviceId &&
    (context.wizardContextCurrent?.() ?? true)
  if (!current()) return
  const body = {
    name: values.name,
    locationId: values.locationId || null,
    priceFrom: parseAmount(values.priceFrom),
    priceTo: parseAmount(values.priceTo),
    currency: values.currency.toUpperCase(),
  }
  const result = await commands
    .mutateAsync(
      context.serviceId
        ? { tenantId: context.tenantId, kind: 'update', serviceId: context.serviceId, body }
        : { tenantId: context.tenantId, kind: 'create', body },
    )
    .catch((error: unknown) => {
      if (current()) emit('failed', error, context.operationKey)
      return null
    })
  if (!result || !current()) return
  if (!context.serviceId && !props.dialog) {
    resetForm({
      values: { name: '', locationId: '', priceFrom: '', priceTo: '', currency: body.currency },
    })
  }
  if (props.dialog) emit('saved', result, context.operationKey)
  else emit('saved', result)
})
async function onSubmit(event: Event) {
  if (
    isSubmitting.value ||
    viewingConflictItem.value ||
    uncertainCreate.value ||
    props.wizardUnavailable ||
    props.wizardContextCurrent?.() === false
  )
    return
  command = {
    tenantId: props.tenantId,
    serviceId: props.service?.id,
    operationKey: props.operationKey,
    wizardContextCurrent: props.wizardContextCurrent,
  }
  isSubmitting.value = true
  try {
    await submit(event)
  } finally {
    isSubmitting.value = false
  }
  if (props.wizard && mounted) await restoreFocus()
}
async function restoreFocus() {
  await nextTick()
  focusField(wizardErrorField.value?.name ?? 'serviceName')
}
function focusField(name: string) {
  const field = formEl.value?.querySelector<HTMLElement>(`[name="${name}"]`)
  field?.focus({ preventScroll: true })
  field?.scrollIntoView?.({ block: 'nearest' })
}
function focusWizardError() {
  if (wizardErrorField.value) focusField(wizardErrorField.value.name)
}
defineExpose({ wizardError, focusWizardError, restoreFocus })
function onCancel(): void {
  emit('cancel')
}
async function clearField(field: (typeof fields)[number]): Promise<void> {
  if (isSubmitting.value) return
  field.value = ''
  await nextTick()
  formEl.value?.querySelector<HTMLInputElement>(`input[name="${field.name}"]`)?.focus()
}
</script>

<template>
  <form
    :id="formId"
    ref="formEl"
    class="flex flex-col"
    :class="dialog ? 'gap-4 md:gap-6' : wizard ? 'flex-1' : 'gap-5'"
    novalidate
    @submit.prevent="onSubmit"
  >
    <div
      :class="
        wizard
          ? 'flex flex-col gap-4 rounded-[20px] border border-line bg-paper p-4 md:rounded-card md:px-6 md:py-5'
          : 'contents'
      "
      :role="wizard ? 'region' : undefined"
      :aria-labelledby="wizard ? 'new-service-title' : undefined"
    >
      <slot name="wizard-heading" />
      <section
        v-if="viewingConflictItem && conflictItem"
        class="rounded-card border border-line p-4"
      >
        <h3 ref="conflictHeading" class="font-semibold" tabindex="-1">{{ conflictItem.name }}</h3>
        <p class="mt-2">
          Все точки ·
          {{
            formatPriceRange(conflictItem.priceFrom, conflictItem.priceTo, conflictItem.currency)
          }}
        </p>
        <UiButton type="button" variant="plain" class="mt-3" @click="returnToForm"
          >Вернуться к форме</UiButton
        >
      </section>
      <slot v-else-if="wizardUnavailable" name="wizard-placeholder" />
      <template v-else>
        <div
          class="grid"
          :class="
            dialog
              ? 'grid-cols-2 gap-4'
              : wizard
                ? 'grid-cols-2 gap-x-3 gap-y-4 md:gap-x-4 md:grid-cols-[minmax(0,240fr)_minmax(0,240fr)_minmax(0,280fr)] md:gap-y-3'
                : 'gap-5 sm:grid-cols-3'
          "
        >
          <UiField
            v-for="field in fields"
            :key="field.key"
            v-slot="{ id, describedBy, invalid }"
            class="min-w-0"
            :class="
              dialog
                ? field.key.startsWith('price')
                  ? ''
                  : 'col-span-2'
                : wizard
                  ? field.key === 'name'
                    ? 'col-span-2'
                    : field.key === 'currency'
                      ? 'col-span-2 md:col-span-1'
                      : field.key === 'locationId'
                        ? 'col-span-2 md:col-span-1'
                        : ''
                  : field.key === 'name' || field.key === 'locationId'
                    ? 'sm:col-span-3'
                    : ''
            "
            :label="field.label"
            :required="wizard && field.key === 'name'"
            :label-style="dialog ? 'compact' : 'default'"
            :description="
              !wizard && !dialog
                ? field.key === 'name'
                  ? `До ${SERVICE_NAME_MAX_LENGTH} символов.`
                  : field.key === 'priceFrom'
                    ? 'Пусто — цена неизвестна.'
                    : ''
                : ''
            "
            :error="wizard && field.key.startsWith('price') ? '' : errors[field.key]"
          >
            <UiSelect
              v-if="field.key === 'locationId' || field.key === 'currency'"
              :id="id"
              v-model="field.value"
              :name="field.name"
              :options="field.key === 'locationId' ? locationOptions : currencyOptions"
              :style="dialog ? { backgroundImage: `url(${serviceChevron})` } : undefined"
              :described-by="describedBy"
              :invalid="invalid"
              :disabled="isSubmitting"
              :class="dialog ? 'disabled:bg-canvas! disabled:opacity-50!' : ''"
            />
            <div v-else :class="wizard ? 'relative' : undefined">
              <UiInput
                :id="id"
                v-model="field.value"
                :name="field.name"
                :inputmode="field.key === 'name' ? undefined : 'decimal'"
                :placeholder="
                  field.key === 'name'
                    ? dialog
                      ? 'Например, Полировка кузова'
                      : wizard
                        ? 'Введите название'
                        : 'Полировка кузова'
                    : wizard
                      ? undefined
                      : dialog
                        ? UNKNOWN_PRICE
                        : '0,00'
                "
                :described-by="
                  wizard && field.key.startsWith('price') ? 'service-price-note' : describedBy
                "
                :invalid="
                  invalid ||
                  (wizard &&
                    field.key.startsWith('price') &&
                    Boolean(errors[field.key] || rangeError))
                "
                :disabled="isSubmitting"
                :class="[
                  dialog ? 'disabled:bg-canvas! disabled:opacity-50!' : '',
                  wizard ? 'pr-11!' : '',
                ]"
                :style="dialog ? { '--color-secondary': 'var(--color-muted)' } : undefined"
              />
              <button
                v-if="wizard && field.value"
                type="button"
                class="absolute top-0 right-0 flex size-[46px] items-center justify-center rounded-field text-secondary hover:text-ink disabled:opacity-50"
                :aria-label="
                  field.key === 'name'
                    ? 'Очистить название услуги'
                    : field.key === 'priceFrom'
                      ? 'Очистить цену от'
                      : 'Очистить цену до'
                "
                :disabled="isSubmitting"
                @click="clearField(field)"
              >
                <UiIcon name="close" class="size-5" />
              </button>
            </div>
          </UiField>
          <p v-if="dialog" class="col-span-2 text-xs leading-[18px] text-muted">
            Цена «от» не может быть выше цены «до». Неуказанная цена не считается нулевой.
          </p>
        </div>
        <p
          v-if="wizard"
          id="service-price-note"
          :class="[
            '-mt-1 text-[15px] leading-[22px]',
            errors.priceFrom || errors.priceTo ? 'text-danger' : 'text-secondary',
          ]"
          aria-live="polite"
        >
          {{
            errors.priceFrom ||
            errors.priceTo ||
            'Для точной цены введите одну сумму в обоих полях. Если цена пока неизвестна, оставьте поля пустыми.'
          }}
        </p>
        <UiAlert
          v-if="errorView && !conflictId"
          tone="danger"
          :title="dialog ? 'Не удалось сохранить услугу' : errorView.title"
          :trace-id="traceId"
          :text-class="dialog ? 'text-sm leading-5' : undefined"
        >
          {{
            uncertainCreate
              ? 'Результат сохранения неизвестен. Проверьте каталог перед новой попыткой.'
              : dialog
                ? 'Введённые данные остались в форме. Повторите сохранение.'
                : errorView.description
          }}
          <template v-if="dialog" #icon><UiGlyph name="circle-alert" class="size-5" /></template>
        </UiAlert>
        <UiAlert v-if="conflictId" tone="danger" title="Услуга уже добавлена импортом">
          Импорт уже добавил услугу «{{ conflictItem?.name ?? values.name }}». Откройте её или
          вернитесь к форме.
          <div class="mt-2 flex flex-wrap gap-2">
            <UiButton v-if="conflictItem" type="button" variant="plain" @click="openConflictItem"
              >Открыть услугу</UiButton
            >
            <UiButton type="button" variant="plain" @click="returnToForm"
              >Вернуться к форме</UiButton
            >
          </div>
        </UiAlert>
        <div
          v-if="!dialog"
          :class="
            wizard ? 'flex items-center justify-end gap-4' : 'flex flex-wrap justify-end gap-3'
          "
        >
          <UiButton v-if="!wizard" variant="secondary" :disabled="isSubmitting" @click="onCancel"
            >Отмена</UiButton
          >
          <UiButton
            type="submit"
            :variant="wizard ? 'outline' : 'primary'"
            :class="[
              wizard &&
                'min-w-[175px] px-3! max-md:w-full disabled:border-transparent! disabled:bg-panel! disabled:text-ink! disabled:opacity-100!',
              showMutedAdd &&
                'md:enabled:border-transparent! md:enabled:bg-panel! md:enabled:text-ink! md:enabled:hover:bg-line!',
            ]"
            :loading="isSubmitting"
            :disabled="Boolean(wizardError)"
          >
            <template v-if="wizard && isSubmitting"
              ><span aria-hidden="true">Добавляем…</span
              ><span class="sr-only">{{ submitLabel ?? 'Добавить услугу' }}</span></template
            >
            <template v-else>{{
              submitLabel ?? (service ? 'Сохранить' : 'Добавить услугу')
            }}</template>
          </UiButton>
        </div>
      </template>
    </div>
    <slot name="wizard-actions" />
  </form>
</template>
