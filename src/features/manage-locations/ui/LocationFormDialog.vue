<script setup lang="ts">
/** Settings retains the confirmed result; onboarding keeps its existing close-on-save flow. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { isUnknownResult } from '@/shared/api'
import { UiAlert, UiButton, UiSavedResult, UiSheetDialog } from '@/shared/ui'
import type { Location } from '@/entities/location'
import type { LocationValues } from '../model/schema'
import LocationForm from './LocationForm.vue'

const props = defineProps<{
  tenantId: string
  location: Location | null
  defaultTimezone: string
  context?: 'settings' | 'onboarding' | undefined
  returnFocus?: (() => HTMLElement | null) | undefined
  creationBlocked?: boolean | undefined
  creationBlockMessage?: string | undefined
  retainedValues?: LocationValues | undefined
  retainedPreview?: boolean | undefined
  retainedDescription?: string | undefined
  commandContext?: (() => string) | undefined
}>()
const emit = defineEmits<{
  saved: [location: Location]
  failed: [error: unknown, values?: LocationValues]
  busy: [busy: boolean]
  showList: []
}>()
const open = defineModel<boolean>('open', { default: false })
let mounted = true
onBeforeUnmount(() => {
  mounted = false
})
function restoreTrigger(event: Event) {
  const target = props.returnFocus?.()
  if (!target) return
  event.preventDefault()
  target.focus({ preventScroll: true })
}
const FORM_ID = 'location-dialog-form'
const busy = ref(false)
const editing = ref<Location | null>(props.location)
const result = ref<Location | null>(null)
const created = ref(false)
const failed = ref(false)
const blocked = ref(false)
const cannotCreate = computed(
  () => props.context !== 'onboarding' && !editing.value && props.creationBlocked === true,
)
watch(
  open,
  (value) => {
    busy.value = false
    if (value) {
      editing.value = props.location
      result.value = null
      failed.value = false
      blocked.value = false
    }
  },
  { immediate: true },
)
watch(busy, (value) => emit('busy', value), { flush: 'sync' })
function onSaved(location: Location): void {
  emit('saved', location)
  if (props.context === 'onboarding') {
    open.value = false
    return
  }
  created.value = !editing.value
  result.value = location
  busy.value = false
}
function onFailed(error: unknown, values?: LocationValues): void {
  failed.value = true
  blocked.value = props.context !== 'onboarding' && !editing.value && isUnknownResult(error)
  if (values) emit('failed', error, values)
  else emit('failed', error)
}
function showList(): void {
  emit('showList')
  open.value = false
}
async function editSaved(): Promise<void> {
  editing.value = result.value
  result.value = null
  failed.value = false
  await nextTick()
  if (mounted) document.querySelector<HTMLInputElement>('#location-dialog-form input')?.focus()
}
</script>

<template>
  <UiSheetDialog
    v-model:open="open"
    vnext
    :outlined-close="context === 'onboarding'"
    :outlined-close-size="44"
    :onboarding-location="context === 'onboarding'"
    :title="retainedPreview ? 'Данные точки' : editing ? 'Изменить точку' : 'Добавить точку'"
    :description="
      result
        ? ''
        : retainedPreview
          ? retainedDescription
          : editing
            ? context === 'onboarding'
              ? 'Проверьте название, часовой пояс и рабочие настройки точки.'
              : 'Пороги считаются только в рабочее время этой точки.'
            : context === 'onboarding'
              ? 'Укажите местное время и пороги ожидания. График настраивается на этом же шаге, после закрытия окна.'
              : 'Укажите местное время и пороги ожидания. График можно настроить после создания.'
    "
    description-in-body
    :settings-form="context !== 'onboarding'"
    :location-form="context !== 'onboarding'"
    :success="Boolean(result)"
    :description-strong="context !== 'onboarding'"
    size="sm"
    footer-fill
    :tablet-as-desktop="context === 'onboarding'"
    :initial-focus="
      context === 'onboarding' && !retainedPreview ? 'input[name=locationName]' : undefined
    "
    :dismissible="!busy"
    :success-height="created ? 575 : 681"
    @close-auto-focus="restoreTrigger"
  >
    <UiSavedResult
      v-if="result"
      class="location-result"
      :title="created ? 'Точка добавлена' : 'Изменения сохранены'"
      :message="
        created
          ? `Точка «${result.name}» успешно добавлена.`
          : `Данные точки «${result.name}» сохранены.`
      "
      edit-label="Изменить точку"
      @ok="open = false"
      @edit="editSaved"
    />
    <UiAlert
      v-if="open && !result && cannotCreate && creationBlockMessage"
      title="Добавление точки недоступно"
      tone="info"
      class="mb-4"
    >
      {{ creationBlockMessage }}
      <slot name="creation-block-action" />
    </UiAlert>
    <LocationForm
      v-if="open && !result"
      :key="editing?.id ?? 'new'"
      variant="dialog"
      :form-id="FORM_ID"
      :tenant-id="tenantId"
      :location="editing"
      :default-timezone="defaultTimezone"
      :context="context"
      :creation-blocked="cannotCreate"
      :retained-values="retainedValues"
      :retained-preview="retainedPreview"
      :command-context="commandContext"
      @saved="onSaved"
      @busy="busy = $event"
      @failed="onFailed"
    />
    <template v-if="!result" #footer>
      <template v-if="retainedPreview">
        <UiButton variant="secondary" @click="open = false">Назад</UiButton>
        <UiButton @click="showList">К списку точек</UiButton>
      </template>
      <template v-else>
        <UiButton
          variant="secondary"
          :class="context !== 'onboarding' ? 'disabled:text-muted' : ''"
          :disabled="busy"
          @click="open = false"
          >Отмена</UiButton
        >
        <UiButton
          type="submit"
          :form="FORM_ID"
          :loading="busy"
          :disabled="blocked || cannotCreate"
          >{{
            blocked
              ? 'Требуется сверка'
              : busy && context !== 'onboarding'
                ? 'Сохраняем…'
                : failed && context !== 'onboarding'
                  ? 'Повторить сохранение'
                  : retainedPreview
                    ? retainedDescription
                    : editing
                      ? context === 'onboarding'
                        ? 'Сохранить изменения'
                        : 'Сохранить точку'
                      : 'Добавить точку'
          }}</UiButton
        >
      </template>
    </template>
  </UiSheetDialog>
</template>

<style>
@media (max-width: 767px) {
  .lr-sc.lr-sheet-onboarding-location {
    inset: 0;
    width: 100%;
    height: 100dvh;
    max-height: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .lr-sc.lr-sheet-onboarding-location > header {
    height: 64px;
    min-height: 64px;
    padding-top: 24px;
    padding-right: 72px;
  }
  .lr-sc.lr-sheet-onboarding-location > header > button {
    top: 16px;
  }
  .lr-sc.lr-sheet-onboarding-location .sheet-body {
    padding-bottom: 16px;
  }
  .lr-sc.lr-sheet-onboarding-location > footer > div {
    justify-content: space-between;
    padding-bottom: max(16px, env(safe-area-inset-bottom));
  }
  .lr-sc.lr-sheet-onboarding-location > footer > div > .ui-button {
    height: 40px;
    min-height: 40px;
    flex: 0 1 auto;
    padding-inline: 14px;
    font-size: 15px;
  }
}
</style>
