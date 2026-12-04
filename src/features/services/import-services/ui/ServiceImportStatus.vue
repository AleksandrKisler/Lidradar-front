<script setup lang="ts">
import { computed } from 'vue'
import type {
  ServiceImportStatusKind,
  ServiceImportStatusPresentation,
} from '../model/presentation'
import ServiceImportSummary from './ServiceImportSummary.vue'
import spinnerIcon from './assets/status-spinner.svg?no-inline'
import errorIcon from './assets/status-error.svg?no-inline'
import expiredIcon from './assets/status-expired.svg?no-inline'

const props = defineProps<{
  view: ServiceImportStatusPresentation
  fileName?: string | undefined
}>()
const copy: Record<
  ServiceImportStatusKind,
  { title: string; description: string; tone: 'waiting' | 'error' | 'expired' }
> = {
  checking: {
    title: 'Проверяем прайс',
    description: 'Проверка покажет, какие услуги добавятся и какие цены изменятся.',
    tone: 'waiting',
  },
  sending: {
    title: 'Импортируем прайс',
    description:
      'Можно закрыть окно. Обработка продолжится, а результат будет доступен в «Услугах».',
    tone: 'waiting',
  },
  recovering: {
    title: 'Проверяем результат импорта',
    description: 'Восстанавливаем состояние отправленного импорта.',
    tone: 'waiting',
  },
  'connection-lost': {
    title: 'Связь прервалась',
    description:
      'Не удалось получить статус импорта. Повторите проверку, чтобы узнать результат отправленной операции.',
    tone: 'error',
  },
  'file-error': {
    title: 'Не удалось проверить прайс',
    description: '',
    tone: 'error',
  },
  stale: {
    title: 'Каталог изменился',
    description: 'Импорт не применён. Проверьте свежий план, если он доступен.',
    tone: 'error',
  },
  failed: {
    title: 'Не удалось применить прайс',
    description: 'Услуги и цены не изменились.',
    tone: 'error',
  },
  'preview-expired': {
    title: 'Срок проверки прайса истёк',
    description: 'Предпросмотр доступен 30 минут.',
    tone: 'expired',
  },
  'result-expired': {
    title: 'Срок хранения результата истёк',
    description: 'Итог доступен 7 суток после завершения импорта.',
    tone: 'expired',
  },
  unavailable: {
    title: 'Импорт недоступен',
    description: 'Проверьте выбранную компанию и права доступа к услугам.',
    tone: 'error',
  },
}

const selected = computed(() => copy[props.view.kind])
const description = computed(() => {
  const message = selected.value.description
  if (props.view.kind !== 'preview-expired') return message
  return props.fileName
    ? `${message} Проверьте прайс заново, чтобы увидеть актуальные изменения.`
    : `${message} Прежний файл недоступен. Выберите файл, чтобы снова проверить прайс.`
})
</script>

<template>
  <div class="flex items-start gap-3" :role="selected.tone === 'waiting' ? 'status' : undefined">
    <span class="mt-1.5 grid size-5 shrink-0 place-items-center">
      <img
        v-if="selected.tone === 'waiting'"
        :src="spinnerIcon"
        alt=""
        class="motion-safe:animate-spin"
      />
      <img v-else :src="selected.tone === 'expired' ? expiredIcon : errorIcon" alt="" />
    </span>
    <div class="min-w-0 flex-1">
      <div class="status-heading">
        <h2 class="text-[28px] leading-[34px] font-semibold md:text-[32px] md:leading-10">
          {{ selected.title }}
        </h2>
        <p
          v-if="fileName"
          class="mt-2 font-medium wrap-anywhere text-[#495b72] md:mt-0 md:text-right"
        >
          {{ fileName }}
        </p>
      </div>
      <p v-if="description" class="mt-4 text-[15px]">{{ description }}</p>
      <div v-if="view.issue" class="mt-4 wrap-anywhere">
        <p class="font-medium">{{ view.issue.title }}</p>
        <p v-if="view.issue.description" class="mt-1 text-[15px] text-[#495b72]">
          {{ view.issue.description }}
        </p>
      </div>
    </div>
  </div>
  <ServiceImportSummary v-if="view.counts" :result="true" :counts="view.counts" :rows="[]" />
</template>

<style scoped>
@media (min-width: 768px) {
  .status-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 30%);
    gap: 16px;
  }
}
</style>
