<script setup lang="ts">
import { computed } from 'vue'
import type { AnalyticsSummary, RiskPrecisionReport } from '@/entities/report'
import { UiCard } from '@/shared/ui'
import RiskTypeTable from './RiskTypeTable.vue'
import PrecisionTable from './PrecisionTable.vue'
import AnalyticsLoading from './AnalyticsLoading.vue'

const props = defineProps<{
  summary?: AnalyticsSummary | undefined
  report?: RiskPrecisionReport | undefined
  summaryError?: boolean
  precisionError?: boolean
  timeZone: string
}>()
const metrics = computed(() =>
  props.summary
    ? [
        { label: 'Найдено', value: props.summary.risks.detected, hint: '6 типов рисков' },
        { label: 'С действием', value: props.summary.risks.acted, hint: 'По дате действия' },
        { label: 'Закрыто', value: props.summary.risks.resolved, hint: 'По дате закрытия' },
        { label: 'Ложных', value: props.summary.risks.falsePositive, hint: 'За выбранный период' },
      ]
    : [],
)
</script>

<template>
  <div class="quality-panel">
    <AnalyticsLoading v-if="!summary && summaryError" variant="risk-events" state="error"
      ><template #error><slot name="summary-state" /></template
    ></AnalyticsLoading>
    <slot v-else-if="!summary" name="summary-state" />
    <template v-if="summary">
      <div class="event-metrics" role="list" aria-label="Сводка событий рисков">
        <div
          v-for="(metric, index) in metrics"
          :key="metric.label"
          role="listitem"
          class="event-metric"
          :class="{ accent: index === 0 }"
        >
          <p class="metric-label">
            {{ metric.label }}
          </p>
          <p class="metric-value">{{ metric.value.toLocaleString('ru-RU') }}</p>
          <p class="metric-hint">{{ metric.hint }}</p>
        </div>
      </div>
    </template>
    <UiCard
      v-if="summary"
      as="section"
      :padded="false"
      class="quality-section"
      aria-label="Риски по типам"
    >
      <h2>Риски по типам</h2>
      <p class="section-description">
        Найденные риски считаются по дате обнаружения. Действия и закрытия — по дате события.
      </p>
      <RiskTypeTable :rows="summary.risks.byType" />
    </UiCard>
    <UiCard
      as="section"
      :padded="false"
      class="quality-section"
      aria-label="Точность по оценкам команды"
    >
      <h2>Точность по оценкам команды</h2>
      <p class="section-description">
        Каждый обнаруженный риск учитывается один раз по последнему вердикту команды.
      </p>
      <AnalyticsLoading v-if="!report && precisionError" variant="risk-precision" state="error"
        ><template #error><slot name="precision-state" /></template
      ></AnalyticsLoading>
      <slot v-else-if="!report" name="precision-state" />
      <PrecisionTable v-if="report" :report="report" :time-zone="timeZone" />
    </UiCard>
    <p class="quality-footer">
      Показатели отражают записанные факты. Оценки сделок и исходы не заменяют подтверждённые
      оплаты.
    </p>
  </div>
</template>

<style scoped>
/* Error content replaces the metrics; approved E states retain a 24px bottom inset. */
.quality-section:has(:deep([role='alert'])) {
  padding-bottom: 24px;
}
.quality-footer {
  color: var(--color-secondary);
  font-size: 12px;
  line-height: 18px;
}
.quality-panel {
  display: grid;
  min-width: 0;
}
.quality-section {
  display: grid;
  align-content: start;
}
h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
}
.section-description {
  color: var(--color-secondary);
}
.event-metrics {
  display: grid;
  align-items: start;
}
.event-metric {
  display: grid;
  align-content: start;
  min-width: 0;
}
.metric-label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-muted);
  line-height: 20px;
}
.metric-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.accent .metric-value {
  color: #0066dc;
}
.metric-hint {
  color: var(--color-muted);
}
.quality-panel {
  gap: 20px;
}
.quality-section {
  padding: 20px;
  border: 0;
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0d;
  gap: 12px;
}
.section-description {
  font-size: 13px;
  line-height: 19px;
}
.event-metrics {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.event-metric {
  padding: 16px 20px;
  min-height: 122px;
  border-radius: 24px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px #3c587d0d;
  gap: 4px;
}
.event-metric.accent {
  background: var(--color-analytics-accent-surface);
}
.metric-label {
  font-size: 13px;
  font-weight: 400;
}
.metric-value {
  font-size: 32px;
  line-height: 40px;
}
.metric-hint {
  margin-top: 4px;
  font-size: 13px;
  line-height: 19px;
}
.quality-footer {
  display: none;
}
@media (min-width: 1200px) {
  .event-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
