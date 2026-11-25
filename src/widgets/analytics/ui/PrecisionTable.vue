<script setup lang="ts">
/** Последний вердикт по каждому риску когорты; KPI — сумма TP / сумма TP+FP. */
import { computed } from 'vue'
import { riskTypeLabel } from '@/entities/risk'
import {
  formatPercent,
  ratio,
  type RiskPrecisionItem,
  type RiskPrecisionReport,
} from '@/entities/report'

const props = defineProps<{ report: RiskPrecisionReport; timeZone: string }>()
const order: RiskPrecisionItem['riskType'][] = [
  'NO_RESPONSE',
  'CUSTOMER_SILENT_AFTER_PRICE',
  'BOOKING_NOT_CONFIRMED',
  'PROMISE_NOT_FULFILLED',
  'FOLLOW_UP_CANDIDATE',
  'UNFINISHED_AGREEMENT',
]
const items = computed(() =>
  order.map(
    (riskType) =>
      props.report.items.find((item) => item.riskType === riskType) ?? {
        riskType,
        totalRisks: 0,
        withFeedback: 0,
        truePositives: 0,
        falsePositives: 0,
        precision: null,
        falsePositiveRate: null,
        coverageRate: 0,
        reliable: false,
      },
  ),
)
const totals = computed(() =>
  props.report.items.reduce(
    (sum, item) => ({
      risks: sum.risks + item.totalRisks,
      feedback: sum.feedback + item.withFeedback,
      tp: sum.tp + item.truePositives,
      fp: sum.fp + item.falsePositives,
    }),
    { risks: 0, feedback: 0, tp: 0, fp: 0 },
  ),
)
const metrics = computed(() => [
  { label: 'Рисков', value: count(totals.value.risks), hint: 'Обнаружены в периоде' },
  { label: 'Оценено', value: count(totals.value.feedback), hint: 'Рисков с оценкой' },
  {
    label: 'Покрытие',
    value: formatPercent(ratio(totals.value.feedback, totals.value.risks) ?? 0),
    hint: `${count(totals.value.feedback)} из ${count(totals.value.risks)}`,
  },
  {
    label: 'Точность',
    value: formatPercent(ratio(totals.value.tp, totals.value.tp + totals.value.fp)),
    hint:
      totals.value.tp + totals.value.fp > 0
        ? `${count(totals.value.tp)} из ${count(totals.value.tp + totals.value.fp)}`
        : 'Нет вердиктов',
  },
])
function count(value: number) {
  return value.toLocaleString('ru-RU')
}
function date(value: string, exclusive = false) {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: props.timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.parse(value) - (exclusive ? 1 : 0)))
}
function basis(item: RiskPrecisionItem) {
  if (item.totalRisks === 0) return 'Рисков за период нет'
  if (item.withFeedback === 0) return 'Нет вердиктов'
  if (!item.reliable)
    return `Недостаточно оценок · ${count(item.withFeedback)} из ${count(item.totalRisks)}`
  return `Подтверждено: ${count(item.truePositives)} · Ложных: ${count(item.falsePositives)}`
}
function values(item: RiskPrecisionItem) {
  return [
    ['Рисков', count(item.totalRisks)],
    ['Оценено', count(item.withFeedback)],
    ['Покрытие', formatPercent(item.coverageRate)],
    ['Точность', formatPercent(item.precision)],
    ['Ложные', formatPercent(item.falsePositiveRate)],
  ]
}
</script>

<template>
  <div class="precision-content">
    <p class="window">
      Окно обнаружения: {{ date(report.from) }} — {{ date(report.to, true) }}. Порог текущего
      отчёта: {{ formatPercent(report.minimumCoverage) }}.
    </p>
    <div class="precision-metrics" role="list" aria-label="Сводка точности">
      <div
        v-for="(metric, index) in metrics"
        :key="metric.label"
        role="listitem"
        class="precision-metric"
        :class="{ accent: index === 3 }"
      >
        <p class="metric-label">
          {{ metric.label }}
        </p>
        <p class="metric-value">{{ metric.value }}</p>
        <p class="metric-hint">{{ metric.hint }}</p>
      </div>
    </div>
    <div class="precision-table-header" aria-hidden="true">
      <span>Тип риска</span><span>Рисков</span><span>Оценено</span><span>Покрытие</span
      ><span>Точность</span><span>Ложные</span><span>Основание</span>
    </div>
    <div class="precision-types" role="list" aria-label="Точность сигналов по типам">
      <article
        v-for="item in items"
        :key="item.riskType"
        role="listitem"
        class="precision-type"
        :class="{ empty: item.withFeedback === 0, low: item.withFeedback > 0 && !item.reliable }"
      >
        <h3>{{ riskTypeLabel(item.riskType) }}</h3>
        <dl>
          <div v-for="[label, value] in values(item)" :key="label">
            <dt>{{ label }}</dt>
            <dd>
              {{ value }}<span v-if="value === '—'" class="sr-only"> Недостаточно данных</span>
            </dd>
          </div>
        </dl>
        <p class="basis-label">Основание</p>
        <p class="basis">
          {{ basis(item)
          }}<span v-if="!item.reliable && item.withFeedback > 0" class="sr-only">
            · низкое покрытие</span
          >
        </p>
      </article>
    </div>
    <p class="precision-note">
      «—» означает, что оценок нет. Низкое покрытие не является ошибкой. Поздние вердикты могут
      уточнять отчёт.
    </p>
  </div>
</template>

<style scoped>
.precision-content {
  display: grid;
  min-width: 0;
  gap: 16px;
}
.window,
.basis-label,
.basis {
  color: var(--color-secondary);
}
.precision-note {
  font-size: 12px;
  line-height: 18px;
  color: var(--color-secondary);
}
.precision-metrics {
  display: grid;
  align-items: start;
}
.precision-metric {
  min-width: 0;
  display: grid;
  align-content: start;
}
.metric-label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-muted);
}
.metric-value {
  font-weight: 600;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.metric-hint {
  color: var(--color-muted);
  font-size: 12px;
  line-height: 18px;
}
.precision-type {
  min-width: 0;
}
h3 {
  margin-bottom: 12px;
  overflow-wrap: anywhere;
}
dl {
  display: grid;
}
dl > div {
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  line-height: 22px;
}
dt {
  color: var(--color-secondary);
}
dd {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.basis-label {
  margin-top: 12px;
}
.basis {
  margin-top: 8px;
}
.window {
  order: 4;
  font-size: 12px;
  line-height: 18px;
}
.precision-metrics {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.precision-metric {
  padding: 12px 16px;
  min-height: 90px;
  gap: 4px;
  border-radius: 12px;
  background: #f3f5f9;
}
.precision-metric.accent {
  background: var(--color-analytics-accent-surface);
}
.metric-label {
  font-size: 13px;
  line-height: 19px;
}
.metric-value {
  font-size: 24px;
  line-height: 30px;
}
.accent .metric-value {
  color: var(--color-ink);
}
.precision-types {
  display: block;
}
.precision-type,
.precision-type.empty,
.precision-type.low {
  min-height: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 16px 4px;
  border-bottom: 1px solid var(--color-line);
}
h3 {
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
}
dl {
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
dl > div {
  display: block;
}
dt {
  font-size: 12px;
  line-height: 18px;
}
dd {
  font-size: 13px;
  line-height: 19px;
  font-weight: 400;
  text-align: left;
}
.basis-label,
.basis {
  display: inline;
  font-size: 12px;
  line-height: 18px;
}
.basis-label {
  margin-right: 16px;
}
.low .basis {
  color: var(--color-secondary);
}
.precision-table-header {
  display: none;
}
@media (min-width: 1200px) {
  .precision-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .precision-type,
  .precision-table-header {
    display: grid;
    grid-template-columns: minmax(0, 2.5fr) repeat(5, minmax(0, 0.7fr)) minmax(0, 2fr);
    align-items: center;
    gap: 12px;
  }
  .precision-table-header {
    padding: 12px;
    background: #f3f5f9;
    border-radius: 8px;
    font-size: 12px;
    line-height: 18px;
  }
  .precision-table-header span:not(:first-child):not(:last-child) {
    text-align: right;
  }
  .precision-types {
    margin-top: -16px;
  }
  .precision-type {
    padding: 12px;
    min-height: 44px;
  }
  h3 {
    margin: 0;
  }
  dl,
  dl > div {
    display: contents;
  }
  dt,
  .basis-label {
    display: none;
  }
  dd {
    text-align: right;
  }
  .basis {
    font-size: 13px;
    line-height: 19px;
    margin: 0;
  }
}
</style>
