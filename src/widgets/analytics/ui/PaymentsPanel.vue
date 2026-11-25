<script setup lang="ts">
import type { AnalyticsSummary, Payment } from '@/entities/report'
import { formatMoney } from '@/shared/lib'
import { UiCard } from '@/shared/ui'
import PaymentsTable from './PaymentsTable.vue'
import AnalyticsLoading from './AnalyticsLoading.vue'

defineProps<{
  summary?: AnalyticsSummary | undefined
  currency?: string | undefined
  summaryError?: boolean
  journalError?: boolean
  items: Payment[]
  hasMore: boolean
  loadingMore: boolean
  timeZone: string
  nextError?: unknown
  invalidCursor?: boolean | undefined
}>()
const emit = defineEmits<{
  more: []
  reset: []
  navigate: [context: { eventId: string; link?: string }]
}>()
</script>

<template>
  <div class="payments-panel">
    <div v-if="summary" class="payments-summary" aria-label="Итоги оплат за период">
      <UiCard class="payment-metric" :padded="false">
        <p class="payment-metric-label">Подтверждено · {{ summary.revenue.currency }}</p>
        <p class="payment-metric-value">
          {{ formatMoney(summary.revenue.confirmed, summary.revenue.currency) ?? '—' }}
        </p>
        <p class="payment-metric-hint">В валюте организации</p>
      </UiCard>
      <UiCard class="payment-metric payment-metric-recovered" :padded="false">
        <p class="payment-metric-label">Из них возвращено</p>
        <p class="payment-metric-value">
          {{ formatMoney(summary.revenue.confirmedRecovered, summary.revenue.currency) ?? '—' }}
        </p>
        <p class="payment-metric-hint">Со связью с работой по риску</p>
      </UiCard>
    </div>
    <AnalyticsLoading
      v-else-if="summaryError"
      variant="payment-totals"
      state="error"
      :currency="currency"
      ><template #error><slot name="summary-state" /></template
    ></AnalyticsLoading>
    <slot v-else name="summary-state" />
    <p class="payments-note">
      «Из них возвращено» — выручка после работы с риском, не возврат денег клиенту.
    </p>
    <UiCard
      as="section"
      class="payments-journal"
      :padded="false"
      aria-label="Журнал подтверждённых оплат"
    >
      <h3 id="analytics-payments-journal" class="payments-heading" tabindex="-1">
        Журнал подтверждённых оплат
      </h3>
      <p class="payments-subtitle">
        От новых к старым · даты и время по часовому поясу организации
      </p>
      <p class="payments-note">
        Итоги — за весь период<template v-if="summary"
          >, только {{ summary.revenue.currency }}</template
        >. Журнал может быть загружен частично; валюты не пересчитываются.
      </p>
      <AnalyticsLoading v-if="journalError" variant="payment-journal" state="error"
        ><template #error><slot name="payments-state" /></template
      ></AnalyticsLoading>
      <slot v-else name="payments-state">
        <PaymentsTable
          :items="items"
          :has-more="hasMore"
          :loading-more="loadingMore"
          :time-zone="timeZone"
          :next-error="nextError"
          :invalid-cursor="invalidCursor"
          @more="emit('more')"
          @reset="emit('reset')"
          @navigate="emit('navigate', $event)"
        />
      </slot>
    </UiCard>
  </div>
</template>

<style scoped>
.payments-panel {
  display: flex;
  min-width: 0;
  flex-direction: column;
}
.payments-summary {
  display: grid;
}
.payment-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  overflow-wrap: anywhere;
}
.payment-metric-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  line-height: 20px;
}
.payment-metric-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.payment-metric-hint {
  color: #565b64;
}
.payments-note {
  color: #565b64;
  font-size: 12px;
  line-height: 18px;
}
.payment-metric-recovered {
  border-color: #b6cff2;
}
.payments-journal {
  display: flex;
  flex-direction: column;
}
.payments-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
}
.payments-subtitle {
  color: #565b64;
}
@media (min-width: 640px) {
  .payments-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.payments-panel {
  gap: 16px;
}
.payments-summary {
  gap: 20px;
}
.payment-metric {
  padding: 16px 20px;
  min-height: 122px;
  border: 0;
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0d;
  gap: 4px;
}
.payment-metric-label {
  color: var(--color-secondary);
  font-weight: 400;
}
.payment-metric-value {
  font-size: 32px;
  line-height: 40px;
}
.payment-metric-hint {
  margin-top: 4px;
  font-size: 13px;
  line-height: 19px;
}
.payment-metric-recovered {
  background: var(--color-analytics-accent-surface);
}
.payment-metric-recovered .payment-metric-value {
  color: var(--color-link, var(--color-brand));
}
.payments-journal {
  padding: 20px;
  border: 0;
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0d;
  gap: 12px;
}
.payments-journal > .payments-note {
  order: 5;
}
.payments-subtitle {
  font-size: 13px;
  line-height: 19px;
}
</style>
