<script setup lang="ts">
/**
 * Плитки сводки Radar. Все значения принадлежат одному снимку сервера:
 * при ошибке прежние числа не заменяются нулями, а показывается состояние
 * ошибки с повтором. Термины денег фиксированы: «потенциальная» и
 * «подтверждённо возвращённая» выручка.
 *
 * Компактная раскладка выбирается по ширине самой сводки (container query),
 * а не окна: в узкой колонке плитки — строки «название — значение», в
 * широкой — три колонки. Если у части сделок нет суммы, показывается
 * известная сумма и «+ ?» вместо слов «сумма не определена».
 */
import { computed } from 'vue'
import { formatAmount, formatMoney } from '@/shared/lib'
import { UiErrorState, UiSkeleton } from '@/shared/ui'
import type { RadarSummary } from '@/entities/risk'

const props = defineProps<{
  summary: RadarSummary | undefined
  /** Валюта организации; без неё суммы не форматируются. */
  currency: string | null
  loading: boolean
  error: unknown
}>()

const emit = defineEmits<{ retry: [] }>()

const money = (value: string | undefined) =>
  value !== undefined && props.currency ? formatMoney(value, props.currency) : null

/** Известная часть потенциальной выручки; без валюты — только число. */
function knownPotential(summary: RadarSummary): string {
  return money(summary.potentialRevenue) ?? formatAmount(summary.potentialRevenue) ?? '0'
}

const tiles = computed(() => {
  const summary = props.summary
  if (!summary) return []
  const unknown = summary.opportunitiesWithUnknownAmount
  return [
    {
      key: 'open',
      label: 'Активных рисков',
      value: String(summary.openRisks),
      unknownSum: false,
      note: `из них критичных: ${summary.criticalRisks}`,
    },
    {
      key: 'potential',
      label: 'Потенциал сделок под риском',
      value: unknown > 0 ? knownPotential(summary) : (money(summary.potentialRevenue) ?? '—'),
      unknownSum: unknown > 0,
      note: unknown > 0 ? `сделок без суммы: ${unknown}` : 'оценка открытых сделок под риском',
    },
    {
      key: 'recovered',
      label: 'Подтверждённо возвращённая выручка',
      value: money(summary.confirmedRecoveredRevenue) ?? '—',
      unknownSum: false,
      // Подпись периода — RELEASE-SCOPE RC-04: значение `confirmedRecoveredRevenue` — за всё время.
      note: 'За всё время',
    },
  ]
})
</script>

<template>
  <section aria-labelledby="radar-summary-title">
    <h2 id="radar-summary-title" class="sr-only">Сводка</h2>
    <div
      v-if="loading && !summary"
      class="@container overflow-hidden rounded-[14px] border border-hairline bg-paper"
      role="status"
      aria-label="Загрузка сводки"
    >
      <div class="grid grid-cols-2 gap-4 p-4 @[560px]:grid-cols-3 @[860px]:p-0">
        <div
          v-for="index in 3"
          :key="index"
          class="@[860px]:h-[136px] @[860px]:px-[23px] @[860px]:py-[18px]"
        >
          <UiSkeleton class="h-3 w-24" />
          <UiSkeleton class="mt-3 h-6 w-20 @[860px]:mt-6 @[860px]:h-9 @[860px]:w-40" />
        </div>
      </div>
    </div>
    <UiErrorState
      v-else-if="error && !summary"
      :error="error"
      title="Не удалось загрузить сводку"
      @retry="emit('retry')"
    />
    <template v-else>
      <p v-if="error" class="mb-2 text-xs leading-[18px] text-warning" role="status">
        Не удалось обновить сводку: показаны прежние значения.
      </p>
      <ul class="quiet-metrics">
        <li v-for="tile in tiles" :key="tile.key" :class="`quiet-${tile.key}`">
          <p class="text-[15px] leading-[22px] text-ink">{{ tile.label }}</p>
          <p class="quiet-value text-[28px] leading-[34px] font-semibold text-ink tabular-nums">
            {{ tile.value
            }}<template v-if="tile.unknownSum"
              ><span aria-hidden="true" class="ms-[0.2em] inline-block whitespace-nowrap">+ ?</span
              ><span class="sr-only"> плюс сделки без суммы</span></template
            >
          </p>
          <p class="text-[14px] leading-[20px] text-ink">{{ tile.note }}</p>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.quiet-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 32px;
  padding: 16px 24px;
}
.quiet-metrics li {
  min-width: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 1023px) {
  .quiet-metrics {
    padding: 16px;
    gap: 16px;
    border-radius: 24px;
    background: #ffffffb8;
  }
}
@media (max-width: 767px) {
  .quiet-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 12px;
    row-gap: 0;
  }
  .quiet-metrics > li:not(.quiet-open) {
    display: grid;
    grid-row: span 3;
    grid-template-rows: subgrid;
    row-gap: 0;
  }
  .quiet-potential .quiet-value {
    font-size: 22px;
    line-height: 28px;
  }
  .quiet-open {
    grid-column: span 2;
    margin-bottom: 12px;
    display: grid;
    grid-template-columns: 1fr 1.5fr;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--color-line);
  }
  .quiet-open > p:last-child {
    grid-column: 2;
    grid-row: 1 / 3;
    align-self: center;
    text-align: right;
  }
}
</style>

<style scoped>
/* D4 3066:65419–65422: 112px quiet metrics; 16/22 + 28/34 + 16/22, gap4, py12. */
@media (min-width: 1024px) {
  .quiet-metrics {
    grid-template-columns: 242px repeat(2, minmax(0, 1fr));
    gap: 0;
    padding: 0;
    min-height: 112px;
  }
  .quiet-metrics > li {
    display: flex;
    min-height: 112px;
    flex-direction: column;
    gap: 4px;
    padding: 12px 24px;
  }
  .quiet-metrics > li > p:first-child,
  .quiet-metrics > li > p:last-child {
    font-size: 16px;
    line-height: 22px;
  }
  .quiet-metrics > li > p:first-child {
    font-weight: 500;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .quiet-metrics {
    row-gap: 0;
  }
  .quiet-metrics > li {
    display: grid;
    grid-row: span 3;
    grid-template-rows: subgrid;
    row-gap: 0;
  }
}
</style>
