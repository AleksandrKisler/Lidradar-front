<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui'
import { keepTabInside, UiButton } from '@/shared/ui'
import { templateColumns, templateRows, templateUrl } from '../model/template'
import { isServiceImportPlan, type ServiceImportPresentation } from '../model/presentation'
import ServiceImportSummary from './ServiceImportSummary.vue'
import ServiceImportSelection from './ServiceImportSelection.vue'
import ServiceImportStatus from './ServiceImportStatus.vue'
import closeIcon from './assets/close.svg?no-inline'
import continueIcon from './assets/continue.svg?no-inline'
import downloadLinkIcon from './assets/download-link.svg?no-inline'
import downloadPrimaryIcon from './assets/download-primary.svg?no-inline'
import uploadLinkIcon from './assets/upload-link.svg?no-inline'
import uploadTileIcon from './assets/upload-tile.svg?no-inline'
import uploadTilePhoneIcon from './assets/upload-tile-phone.svg?no-inline'

const props = defineProps<{
  companyName?: string | undefined
  contextKey: string
  disabled?: boolean
  presentation?: ServiceImportPresentation | undefined
  banner?: string | undefined
  copied?: boolean
  canCopyResult?: boolean
  canRetryPreview?: boolean
  canStartNew?: boolean
  hasReplacement?: boolean
}>()
const emit = defineEmits<{
  fileSelected: [file: File]
  confirm: []
  select: [values: Readonly<Record<string, string>>]
  retryPreview: [file: File]
  recover: []
  copyResultLink: []
  showReplacement: []
  startNew: []
  close: []
}>()
const open = defineModel<boolean>('open', { default: false })
const showingTemplate = ref(false)
const confirmingExit = ref(false)
const reviewingConfirmation = ref(false)
const selectionValues = ref<Record<string, string>>({})
const plan = computed(() => (isServiceImportPlan(props.presentation) ? props.presentation : null))
const selection = computed(() =>
  props.presentation?.kind === 'selection' ? props.presentation : null,
)
const status = computed(() => {
  const view = props.presentation
  return view && !isServiceImportPlan(view) && view.kind !== 'selection' ? view : null
})
const canCheckSelection = computed(
  () =>
    selection.value?.fields.every((field) => selectionValues.value[field.name] !== undefined) ===
    true,
)
const planTitle = computed(() => {
  switch (plan.value?.kind) {
    case 'result':
      return 'Прайс импортирован'
    case 'fresh':
      return 'План импорта изменился'
    case 'no-changes':
      return 'Без изменений'
    default:
      return 'Проверьте изменения'
  }
})
const planDescription = computed(() => {
  switch (plan.value?.kind) {
    case 'result':
      return 'Изменения сохранены в каталоге услуг.'
    case 'fresh':
      return 'Каталог изменился после проверки. Сверьте актуальные цены и подтвердите новый план.'
    case 'no-changes':
      return 'По этому прайсу не нужно добавлять услуги или менять цены.'
    default:
      return 'Каталог обновится после подтверждения импорта.'
  }
})
const file = shallowRef<File>()
const trigger = useTemplateRef('trigger')
const input = useTemplateRef('input')
const stageHeading = useTemplateRef('stageHeading')
const stay = useTemplateRef('stay')
let previousFocus: HTMLElement | null = null

watch(
  () => props.contextKey,
  () => {
    open.value = false
    reset()
  },
  { flush: 'sync' },
)
watch(selection, () => {
  selectionValues.value = {}
})
watch(plan, () => {
  reviewingConfirmation.value = false
})
watch(open, (isOpen) => {
  if (!isOpen) reset()
})

function reset() {
  file.value = undefined
  showingTemplate.value = false
  confirmingExit.value = false
  reviewingConfirmation.value = false
  selectionValues.value = {}
  previousFocus = null
}

function startNew() {
  const fromResult = plan.value?.kind === 'result'
  reset()
  emit('startNew')
  if (fromResult) void nextTick(() => stageHeading.value?.focus())
}

function closeImport() {
  open.value = false
  emit('close')
}

function requestClose(event?: Event) {
  event?.preventDefault()
  if (confirmingExit.value) return
  const kind = props.presentation?.kind
  const submitted = [
    'sending',
    'recovering',
    'connection-lost',
    'failed',
    'stale',
    'result',
    'result-expired',
    'unavailable',
  ].some((state) => state === kind)
  if (plan.value?.fresh || kind === 'fresh' || (file.value && !submitted)) {
    const invoker = event instanceof MouseEvent ? event.currentTarget : document.activeElement
    previousFocus = invoker instanceof HTMLElement ? invoker : null
    confirmingExit.value = true
    return
  }
  closeImport()
}

function onOpenChange(value: boolean) {
  if (value) open.value = true
  else requestClose()
}

function restoreFocus(event: Event) {
  event.preventDefault()
  requestAnimationFrame(() => {
    const button = trigger.value?.$el
    if (!open.value && button instanceof HTMLElement && button.isConnected) button.focus()
  })
}

function focusStay(event: Event) {
  if (!(stay.value?.$el instanceof HTMLElement)) return
  event.preventDefault()
  stay.value.$el.focus()
}

function restoreBeforeWarning(event: Event) {
  event.preventDefault()
  if (open.value && previousFocus?.isConnected) previousFocus.focus()
  previousFocus = null
}

function showTemplate(value: boolean) {
  showingTemplate.value = value
  void nextTick(() => stageHeading.value?.focus())
}

function previewConfirmation(value: boolean) {
  reviewingConfirmation.value = value
  void nextTick(() => stageHeading.value?.focus())
}

function repeatPreview() {
  if (file.value) emit('retryPreview', file.value)
  else input.value?.click()
}

function selectFile(event: Event) {
  const target = event.currentTarget as HTMLInputElement
  const selected = target.files?.[0]
  target.value = ''
  if (!selected) return
  file.value = selected
  emit('fileSelected', selected)
}
</script>

<template>
  <DialogRoot :open="open" @update:open="onOpenChange">
    <DialogTrigger as-child>
      <UiButton
        ref="trigger"
        variant="ghost"
        class="h-[46px]! shrink-0 gap-2 px-0! font-semibold! text-link!"
        :disabled="disabled"
      >
        Загрузить прайс
        <img :src="uploadLinkIcon" alt="" />
      </UiButton>
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40" />
      <DialogContent
        class="vnext fixed inset-0 z-50 flex h-dvh min-w-0 flex-col bg-paper"
        @escape-key-down="requestClose"
        @close-auto-focus="restoreFocus"
        @interact-outside.prevent
        @keydown.capture="keepTabInside"
      >
        <header class="import-header">
          <div class="min-w-0">
            <DialogTitle
              class="text-xl leading-[26px] font-semibold wrap-anywhere xl:text-[28px] xl:leading-[34px]"
            >
              Загрузить прайс
            </DialogTitle>
            <DialogDescription class="import-context">
              <span v-if="companyName">Компания: {{ companyName }}</span>
              <span v-if="companyName" class="hidden md:inline" aria-hidden="true">·</span>
              <span>Область: Все точки</span>
            </DialogDescription>
          </div>
          <button
            type="button"
            class="import-close"
            aria-label="Закрыть импорт"
            @click="requestClose"
          >
            <img :src="closeIcon" alt="" />
          </button>
        </header>

        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div class="import-body">
            <p v-if="banner" role="alert" class="mb-4 text-[15px]">{{ banner }}</p>
            <template v-if="showingTemplate">
              <h2 ref="stageHeading" class="import-heading" tabindex="-1">Шаблон прайса</h2>
              <p class="import-description">
                «Название услуги» и «Цена» — обязательные колонки. «Валюта» — по желанию.
              </p>
              <div class="import-table">
                <table class="w-full table-fixed text-left">
                  <colgroup>
                    <col class="w-[43%] md:w-[51%]" />
                    <col class="w-[32%] md:w-[28%]" />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th v-for="column in templateColumns" :key="column" scope="col">
                        {{ column }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in templateRows" :key="row[0]">
                      <td v-for="(cell, column) in row" :key="column">{{ cell }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>

            <ServiceImportStatus v-else-if="status" :view="status" :file-name="file?.name" />

            <template v-else-if="selection">
              <div class="import-stage-intro">
                <h2 class="import-heading">{{ selection.title }}</h2>
                <div class="import-source">
                  <p v-if="file" class="font-medium">{{ file.name }}</p>
                  <p v-if="selection.source" class="text-[15px] text-[#495b72]">
                    {{ selection.source }}
                  </p>
                </div>
              </div>
              <ServiceImportSelection
                :view="selection"
                :values="selectionValues"
                @choose="(name, value) => (selectionValues[name] = value)"
              />
            </template>

            <template v-else-if="plan && reviewingConfirmation">
              <div class="import-stage-intro">
                <h2 ref="stageHeading" class="import-heading" tabindex="-1">Подтвердите импорт</h2>
                <p v-if="file" class="import-source font-medium text-[#495b72]">{{ file.name }}</p>
              </div>
              <ServiceImportSummary
                :result="true"
                :counts="plan.confirmationCounts ?? plan.counts.slice(0, 2)"
                :rows="[]"
              />
              <p class="mt-4 text-[15px] text-[#495b72]">
                Изменения применятся после подтверждения.
              </p>
            </template>

            <template v-else-if="plan">
              <div class="import-stage-intro">
                <div>
                  <h2 ref="stageHeading" class="import-heading" tabindex="-1">{{ planTitle }}</h2>
                  <p class="import-description">{{ planDescription }}</p>
                </div>
                <div
                  v-if="file || plan.source"
                  class="import-source"
                  :class="{
                    'flex items-center justify-between gap-3 md:justify-end':
                      file && plan.kind === 'preview',
                  }"
                >
                  <div class="min-w-0">
                    <p v-if="file" class="font-medium">{{ file.name }}</p>
                    <p v-if="plan.source" class="text-[15px] text-[#495b72]">{{ plan.source }}</p>
                  </div>
                  <UiButton
                    v-if="file && plan.kind === 'preview'"
                    variant="plain"
                    class="shrink-0 text-link!"
                    @click="requestClose"
                    >Назад</UiButton
                  >
                </div>
              </div>
              <ServiceImportSummary
                :result="plan.kind === 'result'"
                :counts="plan.counts"
                :rows="plan.rows"
                :issue="plan.issue"
              />
              <div
                v-if="plan.kind === 'result' && (canCopyResult || canStartNew)"
                class="mt-4 flex flex-wrap gap-3"
              >
                <UiButton
                  v-if="canCopyResult"
                  variant="secondary"
                  class="import-secondary"
                  @click="emit('copyResultLink')"
                  >{{ copied ? 'Ссылка скопирована' : 'Скопировать ссылку на итог' }}</UiButton
                >
                <UiButton
                  v-if="canStartNew"
                  variant="secondary"
                  class="import-secondary"
                  @click="startNew"
                  >Начать новый импорт</UiButton
                >
              </div>
            </template>

            <div v-else class="import-upload">
              <div class="import-upload-title">
                <h2 ref="stageHeading" class="import-heading" tabindex="-1">
                  Выберите файл с прайсом
                </h2>
                <p class="import-description">
                  Перед импортом вы сможете проверить изменения в каталоге.
                </p>
              </div>
              <div class="import-upload-details">
                <div class="import-file" aria-live="polite">
                  <span class="import-file-icon">
                    <img :src="uploadTilePhoneIcon" alt="" class="xl:hidden" />
                    <img :src="uploadTileIcon" alt="" class="max-xl:hidden" />
                  </span>
                  <div class="min-w-0">
                    <p class="font-medium wrap-anywhere">{{ file?.name ?? 'Файл не выбран' }}</p>
                    <p class="text-[15px] text-[#495b72]">XLSX, XLS, ODS или CSV · до 5 МиБ</p>
                  </div>
                </div>
                <div class="import-requirements">
                  <h3 class="text-xl leading-[26px] font-semibold">Требования к таблице</h3>
                  <p class="text-[#495b72]">До 1 000 строк данных без заголовка.</p>
                  <p>Обязательные колонки — «Название услуги» и «Цена».</p>
                  <p>«Валюта» — необязательная колонка.</p>
                </div>
              </div>
              <aside class="import-template">
                <h3 class="text-xl leading-[26px] font-semibold">Шаблон прайса</h3>
                <p class="text-[#495b72]">
                  В XLSX есть обязательные колонки и примеры точной цены, диапазона и цены по
                  запросу.
                </p>
                <div class="import-template-actions">
                  <UiButton
                    variant="secondary"
                    class="import-secondary px-3!"
                    @click="showTemplate(true)"
                  >
                    Посмотреть шаблон
                  </UiButton>
                  <a :href="templateUrl" download class="import-download-link">
                    Скачать XLSX <img :src="downloadLinkIcon" alt="" />
                  </a>
                </div>
              </aside>
            </div>
          </div>
        </div>

        <input
          ref="input"
          class="hidden"
          type="file"
          aria-label="Файл с прайсом"
          accept=".xlsx,.xls,.ods,.csv"
          @change="selectFile"
        />
        <footer class="import-footer">
          <UiButton
            v-if="
              file &&
              !showingTemplate &&
              ((plan?.kind === 'preview' && reviewingConfirmation) ||
                selection ||
                status?.kind === 'checking' ||
                status?.kind === 'file-error' ||
                status?.kind === 'preview-expired')
            "
            variant="secondary"
            class="import-secondary import-footer-button"
            @click="requestClose"
            >Назад</UiButton
          >
          <UiButton
            v-if="canCopyResult && (status?.kind === 'failed' || status?.kind === 'stale')"
            variant="secondary"
            class="import-secondary import-footer-button"
            @click="emit('copyResultLink')"
            >{{ copied ? 'Ссылка скопирована' : 'Скопировать ссылку на итог' }}</UiButton
          >
          <UiButton
            v-if="
              canStartNew &&
              (status?.kind === 'failed' ||
                status?.kind === 'stale' ||
                status?.kind === 'connection-lost' ||
                status?.kind === 'result-expired' ||
                status?.kind === 'unavailable')
            "
            variant="secondary"
            class="import-secondary import-footer-button"
            @click="startNew"
            >Начать новый импорт</UiButton
          >
          <template v-if="showingTemplate">
            <UiButton
              variant="secondary"
              class="import-secondary import-footer-button"
              @click="showTemplate(false)"
              >К выбору файла</UiButton
            >
            <a :href="templateUrl" download class="import-download-button">
              Скачать XLSX <img :src="downloadPrimaryIcon" alt="" />
            </a>
          </template>
          <template
            v-else-if="presentation?.kind === 'checking' || presentation?.kind === 'result'"
          >
            <UiButton
              :variant="presentation.kind === 'result' ? 'primary' : 'secondary'"
              :class="[
                'import-footer-button ml-auto',
                { 'import-secondary': presentation.kind === 'checking' },
              ]"
              @click="requestClose"
              >{{ presentation.kind === 'result' ? 'К услугам' : 'Закрыть' }}</UiButton
            >
          </template>
          <template v-else-if="status">
            <UiButton
              v-if="status.kind === 'preview-expired'"
              class="import-footer-button ml-auto"
              @click="repeatPreview"
              >{{ file ? 'Проверить заново' : 'Выбрать файл' }}</UiButton
            >
            <UiButton
              v-else-if="status.kind === 'file-error'"
              class="import-footer-button ml-auto"
              @click="canRetryPreview ? repeatPreview() : input?.click()"
              >{{ canRetryPreview ? 'Повторить проверку' : 'Выбрать другой файл' }}</UiButton
            >
            <UiButton
              v-else-if="status.kind === 'stale' && hasReplacement"
              class="import-footer-button ml-auto"
              @click="emit('showReplacement')"
              >Открыть свежий план</UiButton
            >
            <template v-else-if="status.kind === 'connection-lost'">
              <UiButton
                variant="secondary"
                class="import-secondary import-footer-button"
                @click="requestClose"
                >Закрыть</UiButton
              >
              <UiButton class="import-footer-button" @click="emit('recover')"
                >Повторить проверку</UiButton
              >
            </template>
            <UiButton
              v-else-if="
                status.kind === 'failed' ||
                status.kind === 'stale' ||
                status.kind === 'result-expired' ||
                status.kind === 'unavailable'
              "
              class="import-footer-button ml-auto"
              @click="requestClose"
              >К услугам</UiButton
            >
            <UiButton
              v-else
              variant="secondary"
              class="import-secondary import-footer-button ml-auto"
              @click="requestClose"
              >Закрыть</UiButton
            >
          </template>
          <template v-else-if="selection">
            <UiButton
              variant="secondary"
              class="import-secondary import-footer-button"
              @click="input?.click()"
              >Заменить файл</UiButton
            >
            <UiButton
              class="import-footer-button import-matted-when-disabled"
              :disabled="!canCheckSelection"
              @click="emit('select', { ...selectionValues })"
              >Проверить прайс</UiButton
            >
          </template>
          <template v-else-if="plan">
            <UiButton
              v-if="reviewingConfirmation"
              variant="ghost"
              class="import-footer-button text-link!"
              @click="previewConfirmation(false)"
              >К предпросмотру</UiButton
            >
            <UiButton
              v-else-if="plan.kind !== 'result'"
              variant="secondary"
              class="import-secondary import-footer-button"
              @click="input?.click()"
              >Заменить файл</UiButton
            >
            <UiButton
              v-if="plan.kind === 'result' || plan.kind === 'no-changes'"
              class="import-footer-button ml-auto"
              @click="closeImport"
              >К услугам</UiButton
            >
            <UiButton
              v-else
              class="import-footer-button import-matted-when-disabled md:min-w-[224px]"
              :disabled="!plan.canConfirm"
              @click="reviewingConfirmation ? emit('confirm') : previewConfirmation(true)"
              >{{
                plan.kind === 'fresh' && !reviewingConfirmation
                  ? 'К подтверждению'
                  : 'Подтвердить импорт'
              }}</UiButton
            >
          </template>
          <template v-else>
            <UiButton
              variant="secondary"
              class="import-secondary import-footer-button md:min-w-[96px]"
              @click="requestClose"
              >Назад</UiButton
            >
            <UiButton class="import-footer-button" @click="input?.click()">
              {{ file ? 'Заменить файл' : 'Выбрать файл' }}
              <span class="grid size-5 place-items-center"><img :src="continueIcon" alt="" /></span>
            </UiButton>
          </template>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>

  <DialogRoot v-model:open="confirmingExit">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-60 bg-[#192741]/40" />
      <DialogContent
        class="import-close-dialog vnext"
        @interact-outside.prevent
        @open-auto-focus="focusStay"
        @close-auto-focus="restoreBeforeWarning"
        @keydown.capture="keepTabInside"
      >
        <div class="flex items-start justify-between gap-3 md:items-center">
          <DialogTitle class="text-xl leading-[26px] font-semibold"
            >Закрыть импорт без сохранения?</DialogTitle
          >
          <button
            type="button"
            class="import-close"
            aria-label="Остаться в импорте"
            @click="confirmingExit = false"
          >
            <img :src="closeIcon" alt="" />
          </button>
        </div>
        <DialogDescription class="max-md:text-[15px]">
          Если закрыть окно, придётся заново выбрать файл и проверить прайс.
        </DialogDescription>
        <div class="import-close-actions">
          <UiButton
            ref="stay"
            variant="secondary"
            class="import-secondary import-footer-button md:min-w-[124px]"
            @click="confirmingExit = false"
            >Остаться</UiButton
          >
          <UiButton
            variant="danger"
            class="import-footer-button bg-[#9d293b]! hover:bg-[#842131]! md:min-w-[233px]"
            @click="closeImport"
            >Закрыть без сохранения</UiButton
          >
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.import-header,
.import-footer {
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-inline: 16px;
}
.import-header {
  min-height: 94px;
  padding-block: 12px 8px;
  border-bottom: 1px solid var(--color-line);
}
.import-context {
  display: flex;
  flex-wrap: wrap;
  column-gap: 16px;
  flex-direction: column;
  margin-top: 4px;
  color: #495b72;
  font-size: 15px;
  line-height: 22px;
  overflow-wrap: anywhere;
}
.import-close {
  display: grid;
  flex: none;
  width: 44px;
  height: 44px;
  place-items: center;
  border: 1px solid var(--color-control-border, #748298);
  border-radius: 50%;
}
.import-close:hover {
  background: var(--color-canvas);
}
.import-body {
  width: min(100%, 1108px);
  margin-inline: auto;
  padding: 20px 16px 24px;
  font-size: 16px;
  line-height: 22px;
}
.import-heading {
  width: fit-content;
  font-weight: 600;
  font-size: 28px;
  line-height: 34px;
}
.import-heading:focus {
  outline: none;
}
.import-description {
  margin-top: 6px;
  color: #495b72;
}
.import-upload {
  display: grid;
  gap: 18px;
}
.import-upload-details {
  display: grid;
  min-width: 0;
  gap: 18px;
}
.import-file {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  border-radius: 16px;
  background: var(--color-panel);
}
.import-file-icon {
  display: grid;
  flex: none;
  width: 44px;
  height: 44px;
  place-items: center;
  border-radius: 12px;
  background: var(--color-brand);
}
.import-file p + p {
  margin-top: 4px;
}
.import-requirements {
  display: grid;
  gap: 6px;
}
.import-template {
  display: grid;
  align-content: start;
  gap: 10px;
  border-top: 1px solid var(--color-line);
  padding-top: 18px;
}
.import-template-actions,
.import-download-link,
.import-download-button {
  display: flex;
  align-items: center;
  gap: 8px;
}
.import-template-actions {
  flex-wrap: wrap;
  gap: 4px 12px;
}
.import-download-link,
.import-download-button {
  min-height: 40px;
  width: fit-content;
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
}
.import-download-link {
  color: var(--color-link);
}
.import-download-link:hover {
  text-decoration: underline;
}
.import-download-button {
  justify-content: center;
  border-radius: var(--radius-button);
  background: var(--color-brand);
  color: white;
  padding-inline: 16px;
}
.import-download-button:hover {
  background: var(--color-brand-dark);
}
.import-secondary {
  border-color: var(--color-control-border, #748298);
}
.import-footer {
  align-items: center;
  flex-wrap: wrap;
  min-height: 84px;
  border-top: 1px solid var(--color-line);
  padding-block: 12px max(12px, env(safe-area-inset-bottom));
}
.import-matted-when-disabled:disabled {
  opacity: 1;
  color: var(--color-ink);
  background: var(--color-panel);
}
.import-footer-button {
  height: 40px;
  padding-inline: 16px;
}
.import-table {
  margin-top: 18px;
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: 16px;
}
.import-table th,
.import-table td {
  padding: 12px 0 12px 12px;
  overflow-wrap: anywhere;
}
.import-table th {
  background: #edf4ff;
  font-weight: 500;
}
.import-table td {
  border-top: 1px solid var(--color-line);
}
.import-table td:first-child {
  font-weight: 500;
}
.import-table td:last-child {
  color: #495b72;
}
.import-close-dialog {
  position: fixed;
  z-index: 70;
  inset: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
  overflow: auto;
  background: var(--color-paper);
  padding: 20px 24px max(26px, env(safe-area-inset-bottom));
}
.import-close-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
}
.import-source {
  min-width: 0;
  margin-top: 10px;
  overflow-wrap: anywhere;
}
@media (min-width: 768px) {
  .import-header,
  .import-footer {
    padding-inline: 24px;
  }
  .import-header {
    padding-block: 16px;
  }
  .import-context {
    flex-direction: row;
  }
  .import-body {
    padding: 28px 24px 32px;
  }
  .import-heading {
    font-size: 32px;
    line-height: 40px;
  }
  .import-upload {
    grid-template-columns: minmax(0, 480fr) minmax(0, 284fr);
    gap: 24px;
  }
  .import-upload-title {
    grid-column: 1 / -1;
  }
  .import-upload-details {
    align-self: start;
    gap: 20px;
  }
  .import-template {
    min-height: 252px;
    border-top: 0;
    border-inline-start: 1px solid var(--color-line);
    padding: 0 0 0 24px;
  }
  .import-table {
    margin-top: 24px;
  }
  .import-table th,
  .import-table td {
    padding: 12px 0 12px 16px;
  }
  .import-footer-button,
  .import-download-button {
    height: 46px;
    padding-inline: 20px;
  }
  .import-close-dialog {
    inset: 50% auto auto 50%;
    width: min(640px, calc(100% - 48px));
    max-height: calc(100dvh - 48px);
    translate: -50% -50%;
    border-radius: 24px;
    padding: 24px;
  }
  .import-close-actions {
    justify-content: flex-end;
  }
  .import-stage-intro {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 30%);
    gap: 16px;
  }
  .import-source {
    margin-top: 0;
    text-align: right;
  }
}
@media (min-width: 1280px) {
  .import-header,
  .import-footer {
    padding-inline: 48px;
  }
  .import-header {
    padding-block: 18px;
  }
  .import-description {
    margin-top: 8px;
  }
  .import-body {
    width: min(calc(100% - 96px), 1108px);
    padding: 61px 0 40px;
  }
  .import-upload {
    grid-template-columns: minmax(0, 700fr) minmax(0, 372fr);
    gap: 0 36px;
  }
  .import-upload-title {
    grid-column: 1;
    margin-bottom: 28px;
  }
  .import-upload-details {
    gap: 28px;
  }
  .import-file {
    gap: 16px;
    padding: 20px;
  }
  .import-file-icon {
    width: 48px;
    height: 48px;
  }
  .import-requirements {
    gap: 10px;
  }
  .import-template {
    align-self: start;
    grid-column: 2;
    grid-row: 1 / span 2;
    min-height: 264px;
    gap: 16px;
    padding: 4px 0 0 36px;
  }
  .import-table th,
  .import-table td {
    padding: 14px 0 14px 20px;
  }
}
</style>
