<script setup lang="ts">
import { computed } from 'vue'
import { formatMoney, plural } from '@/shared/lib'
import { UiCard, UiGlyph } from '@/shared/ui'
import { recoveredPayments, type AnalyticsSummary } from '@/entities/report'

const props = withDefaults(
  defineProps<{ summary: AnalyticsSummary; variant?: 'all' | 'recovered' | 'risks' }>(),
  { variant: 'all' },
)
const recoveredCount = computed(() => recoveredPayments(props.summary))
const counters = computed(() => [
  {
    label: 'Найдено',
    value: props.summary.risks.detected,
    hint: 'По дате обнаружения',
  },
  { label: 'С действием', value: props.summary.risks.acted, hint: 'По дате действия' },
  {
    label: 'Закрыто',
    value: props.summary.risks.resolved,
    hint: 'По дате закрытия',
  },
  { label: 'Ложных', value: props.summary.risks.falsePositive, hint: 'За выбранный период' },
])
</script>

<template>
  <div class="metrics" :class="`metrics--${variant}`">
    <UiCard
      v-if="variant !== 'risks'"
      class="recovered"
      :padded="false"
      aria-label="Возвращено и подтверждено"
    >
      <p class="metric-label">
        <UiGlyph name="banknote" class="size-4 text-muted" />Возвращено и подтверждено
      </p>
      <p class="metric-value recovered-value" data-testid="recovered-total">
        {{ formatMoney(summary.revenue.confirmedRecovered, summary.revenue.currency) ?? '—' }}
      </p>
      <p class="metric-hint">
        <template v-if="recoveredCount !== null"
          >{{ recoveredCount }} {{ plural(recoveredCount, 'оплата', 'оплаты', 'оплат') }} после
          работы с риском</template
        >
        <template v-else>Число оплат после работы с риском не определено</template>
      </p>
    </UiCard>
    <div
      v-if="variant !== 'recovered'"
      class="risk-metrics"
      role="list"
      aria-label="Показатели рисков"
    >
      <UiCard
        v-for="counter in counters"
        :key="counter.label"
        :padded="false"
        class="risk-metric"
        role="listitem"
      >
        <p class="metric-label">
          {{ counter.label }}
        </p>
        <p class="metric-value">{{ counter.value.toLocaleString('ru-RU') }}</p>
        <p class="metric-hint">{{ counter.hint }}</p>
      </UiCard>
    </div>
  </div>
</template>

<style scoped>
.metrics {
  min-width: 0;
}
.metrics--all {
  display: grid;
  gap: 24px;
}
.recovered {
  padding: 20px 24px;
  min-height: 140px;
  background: var(--color-analytics-accent-surface);
  border-color: var(--color-analytics-accent-border);
}
.metric-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}
.metric-value {
  margin-top: 8px;
  font-size: 36px;
  font-weight: 600;
  line-height: 44px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.recovered-value {
  color: var(--color-brand);
}
.metric-hint {
  margin-top: 8px;
  color: var(--color-secondary);
  font-size: 12px;
  line-height: 18px;
}
.risk-metrics {
  display: grid;
}
@media (min-width: 1200px) {
  .recovered {
    min-height: 160px;
  }
}
.risk-metrics {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.risk-metric {
  padding: 16px 20px;
  min-height: 122px;
  border: 0;
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0d;
}
.risk-metric .metric-label {
  color: var(--color-secondary);
  font-weight: 400;
}
.risk-metric .metric-value {
  font-size: 32px;
  line-height: 40px;
  margin-top: 4px;
}
.risk-metric .metric-hint {
  margin-top: 8px;
  font-size: 13px;
  line-height: 19px;
}
@media (min-width: 1200px) {
  .risk-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
