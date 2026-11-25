<script setup lang="ts">
import { formatMoney, plural } from '@/shared/lib'
import { UiCard } from '@/shared/ui'
import type { AnalyticsSummary } from '@/entities/report'
import MetricCards from './MetricCards.vue'
import RevenueChart from './RevenueChart.vue'
import AttributionBreakdown from './AttributionBreakdown.vue'
import ActivityGrid from './ActivityGrid.vue'
import AnalyticsLoading from './AnalyticsLoading.vue'

defineProps<{ summary?: AnalyticsSummary | undefined; currency?: string | undefined }>()
</script>

<template>
  <AnalyticsLoading v-if="!summary" variant="overview" state="error" :currency="currency"
    ><template #error><slot name="state" /></template
  ></AnalyticsLoading>
  <div v-else class="overview">
    <div class="revenue-layout">
      <RevenueChart
        class="revenue-chart"
        :series="summary.series"
        :currency="summary.revenue.currency"
        :period="summary.period"
        :total="summary.revenue.confirmedRecovered"
        :payment-count="summary.attribution.find((row) => row.type === 'RECOVERED')?.count"
      />
      <UiCard as="section" :padded="false" class="confirmed" aria-label="Подтверждённые оплаты">
        <h3>Подтверждённые оплаты</h3>
        <p class="confirmed-total" data-testid="confirmed-total">
          {{ formatMoney(summary.revenue.confirmed, summary.revenue.currency) ?? '—' }}
        </p>
        <p class="confirmed-hint">
          {{ summary.revenue.confirmedPayments }}
          {{ plural(summary.revenue.confirmedPayments, 'оплата', 'оплаты', 'оплат') }} · в валюте
          организации
        </p>
        <AttributionBreakdown
          :attribution="summary.attribution"
          :currency="summary.revenue.currency"
        />
      </UiCard>
    </div>
    <div class="risk-section">
      <h2>Работа с рисками</h2>
      <p class="section-description">
        Показатели независимы: обнаружение, действие и закрытие считаются по датам этих событий.
      </p>
      <MetricCards :summary="summary" variant="risks" />
      <p class="note">
        Риски считаются по дате обнаружения, действия или закрытия. Это независимые показатели.
      </p>
    </div>
    <h2 class="activity-heading">Операционные показатели</h2>
    <ActivityGrid :summary="summary" />
    <p class="note footer-note">
      Показатели отражают записанные факты. Оценки сделок и исходы не заменяют подтверждённые
      оплаты.
    </p>
  </div>
</template>

<style scoped>
.overview {
  min-width: 0;
}
.revenue-layout {
  display: grid;
}
h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
}
.confirmed-total {
  font-weight: 600;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.confirmed-hint {
  color: var(--color-secondary);
}
@media (min-width: 1200px) {
  .revenue-chart {
    grid-column: 1;
  }
  .confirmed {
    grid-column: 2;
  }
}
.revenue-layout {
  gap: 20px;
}
.revenue-chart {
  margin: 0;
}
.confirmed {
  min-height: 370px;
  padding: 20px;
  border: 0;
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0d;
}
.confirmed-total {
  margin-top: 8px;
  font-size: 32px;
  line-height: 40px;
}
.confirmed-hint {
  margin: 8px 0 20px;
  font-size: 13px;
  line-height: 19px;
}
h2 {
  font-size: 24px;
  line-height: 30px;
  font-weight: 600;
}
.section-description {
  margin: 6px 0 16px;
  font-size: 13px;
  line-height: 19px;
  color: var(--color-secondary);
}
.risk-section {
  margin: 24px 0;
}
.risk-section .note,
.footer-note {
  display: none;
}
.activity-heading {
  margin: 0 0 16px;
}
@media (min-width: 1200px) {
  .revenue-layout {
    grid-template-columns: minmax(0, 664fr) minmax(0, 424fr);
    gap: 20px;
  }
  .revenue-chart,
  .confirmed {
    grid-row: 1;
  }
}
</style>
