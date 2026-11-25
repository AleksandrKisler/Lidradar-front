<script setup lang="ts">
/** Stable V2 data regions: a pending fact is a skeleton, an unavailable fact is never zero. */
import { computed, defineComponent, h } from 'vue'
import { riskTypeLabel, type RiskType } from '@/entities/risk'
import { UiCard, UiSkeleton } from '@/shared/ui'
import arrow from './assets/arrow.svg?no-inline'

const props = withDefaults(
  defineProps<{
    variant: 'overview' | 'risk-events' | 'risk-precision' | 'payment-totals' | 'payment-journal'
    currency?: string | undefined
    timeZone?: string | undefined
    state?: 'loading' | 'error'
  }>(),
  { state: 'loading', currency: undefined, timeZone: undefined },
)
const Placeholder = defineComponent({
  inheritAttrs: false,
  setup:
    (_, { attrs }) =>
    () =>
      props.state === 'error'
        ? h(
            'span',
            { ...attrs, class: [attrs.class, 'unavailable-value'], 'aria-hidden': 'true' },
            '—',
          )
        : h(UiSkeleton, attrs),
})
const riskTypes: readonly RiskType[] = [
  'NO_RESPONSE',
  'CUSTOMER_SILENT_AFTER_PRICE',
  'BOOKING_NOT_CONFIRMED',
  'PROMISE_NOT_FULFILLED',
  'FOLLOW_UP_CANDIDATE',
  'UNFINISHED_AGREEMENT',
]
const eventLabels = ['Найдено', 'С действием', 'Закрыто', 'Ложных']
const precisionLabels = ['Рисков', 'Оценено', 'Покрытие', 'Точность']
const typeLabels = computed(() =>
  props.variant === 'risk-events' ? eventLabels : [...precisionLabels, 'Ложные'],
)
const attribution = ['После работы с риском', 'Без связи с риском', 'Связь не определена']
const activityGroups = [
  {
    title: 'Сообщения',
    labels: ['Всего', 'Входящие', 'Исходящие', 'Новые переписки'],
    hint: 'Сообщения — по дате отправки. Новые переписки — по первому сообщению.',
  },
  {
    title: 'Сделки',
    labels: ['Создано', 'Переход в запись', 'Выиграно', 'Потеряно'],
    hint: 'События за период могут относиться к сделкам, созданным ранее.',
  },
  {
    title: 'Записанные исходы',
    labels: ['Запись', 'Оплачено', 'Потеря'],
    hint: 'Исход «Оплачено» сам по себе не подтверждает выручку.',
  },
]
const estimates = [
  'Открытые сделки, созданные в периоде',
  'Сделки с активным риском',
  'Известная оценка сделок с риском',
]
</script>

<template>
  <div v-if="variant === 'overview'" class="loading-overview" :data-state="state">
    <p v-if="state === 'error'" class="sr-only">Показатели сводки недоступны.</p>
    <div class="revenue-layout">
      <UiCard as="section" :padded="false" class="state-card chart-card">
        <h3>Возвращённая выручка</h3>
        <slot name="error" />
        <Placeholder class="placeholder hero-value" />
        <p class="description">
          Подтверждённые оплаты после работы с риском<template v-if="currency">
            · {{ currency }}</template
          >
        </p>
        <div class="chart-space" aria-hidden="true">
          <Placeholder class="placeholder chart-placeholder" />
        </div>
        <button type="button" disabled class="days-button">
          Данные по дням <span class="arrow-slot"><img :src="arrow" alt="" /></span>
        </button>
      </UiCard>
      <UiCard as="section" :padded="false" class="state-card confirmed-card">
        <h3>Подтверждённые оплаты</h3>
        <Placeholder class="placeholder hero-value" />
        <p class="description">
          В валюте организации<template v-if="currency"> · {{ currency }}</template>
        </p>
        <Placeholder class="placeholder attribution-bar" />
        <dl class="attribution">
          <div v-for="label in attribution" :key="label" class="attribution-row">
            <dt>{{ label }}</dt>
            <dd><Placeholder class="placeholder type-value" /></dd>
          </div>
        </dl>
      </UiCard>
    </div>
    <section class="overview-risk-section">
      <h2>Работа с рисками</h2>
      <p class="description">
        Показатели независимы: обнаружение, действие и закрытие считаются по датам этих событий. Это
        независимые показатели.
      </p>
      <div class="overview-risks">
        <UiCard
          v-for="label in eventLabels"
          :key="label"
          :padded="false"
          class="state-card metric-card"
        >
          <p class="metric-label">{{ label }}</p>
          <Placeholder class="placeholder metric-value" /><Placeholder
            class="placeholder metric-hint"
          />
        </UiCard>
      </div>
    </section>
    <h2>Операционные показатели</h2>
    <div class="activity-grid">
      <UiCard
        v-for="group in activityGroups"
        :key="group.title"
        as="section"
        :padded="false"
        class="state-card activity-group"
      >
        <h3>{{ group.title }}</h3>
        <dl>
          <div v-for="label in group.labels" :key="label" class="activity-row">
            <dt>{{ label }}</dt>
            <dd><Placeholder class="placeholder activity-value" /></dd>
          </div>
        </dl>
        <p class="note">{{ group.hint }}</p>
      </UiCard>
    </div>
    <UiCard as="section" :padded="false" class="state-card estimates-card">
      <h3>Оценки сделок</h3>
      <p class="description">Оценки не являются выручкой и не входят в подтверждённые оплаты.</p>
      <dl class="estimates-grid">
        <div v-for="label in estimates" :key="label">
          <dt>{{ label }}</dt>
          <dd><Placeholder class="placeholder metric-value" /></dd>
        </div>
      </dl>
      <Placeholder class="placeholder estimate-unknown" />
      <p class="note">
        Сделка с несколькими рисками учитывается один раз. Оценка — на текущий момент.
      </p>
    </UiCard>
  </div>
  <div
    v-else-if="variant === 'risk-events' || variant === 'risk-precision'"
    class="quality-loading"
    :class="variant"
    :data-state="state"
  >
    <p v-if="state === 'error'" class="sr-only">Показатели этого блока недоступны.</p>
    <div v-if="variant === 'risk-events'" class="quality-metrics event-metrics">
      <div
        v-for="(label, index) in eventLabels"
        :key="label"
        class="state-card quality-metric"
        :class="{ accent: index === 0 }"
      >
        <p class="metric-label">{{ label }}</p>
        <Placeholder class="placeholder metric-value" /><Placeholder
          class="placeholder metric-hint"
        />
      </div>
    </div>
    <component
      :is="variant === 'risk-events' ? UiCard : 'div'"
      :padded="false"
      :class="variant === 'risk-events' ? 'state-card risk-table-card' : 'precision-state-content'"
    >
      <template v-if="variant === 'risk-events'"
        ><h3>Риски по типам</h3>
        <p class="description">
          Найденные риски считаются по дате обнаружения. Действия и закрытия — по дате события.
        </p></template
      >
      <p v-else-if="state === 'loading'" class="note">Загружаем оценки за выбранный период…</p>
      <slot name="error" />
      <div v-if="variant === 'risk-precision'" class="quality-metrics precision-metrics">
        <div
          v-for="(label, index) in precisionLabels"
          :key="label"
          class="quality-metric"
          :class="{ accent: index === 3 }"
        >
          <p class="metric-label">{{ label }}</p>
          <Placeholder class="placeholder metric-value" /><Placeholder
            class="placeholder metric-hint"
          />
        </div>
      </div>
      <div
        class="quality-table-header"
        :class="{ 'precision-header': variant === 'risk-precision' }"
        aria-hidden="true"
      >
        <span>Тип риска</span><span v-for="label in typeLabels" :key="label">{{ label }}</span
        ><span v-if="variant === 'risk-precision'">Основание</span>
      </div>
      <div class="quality-types" :class="{ 'precision-types': variant === 'risk-precision' }">
        <article v-for="type in riskTypes" :key="type" class="quality-type">
          <h3>{{ riskTypeLabel(type) }}</h3>
          <dl>
            <div v-for="label in typeLabels" :key="label">
              <dt>{{ label }}</dt>
              <dd><Placeholder class="placeholder type-value" /></dd>
            </div>
          </dl>
          <div v-if="variant === 'risk-precision'" class="precision-basis" aria-hidden="true">
            <Placeholder class="placeholder" /><Placeholder class="placeholder" />
          </div>
        </article>
      </div>
      <p v-if="variant === 'risk-precision'" class="note">
        «—» означает, что оценок нет. Низкое покрытие не является ошибкой. Поздние вердикты могут
        уточнять отчёт.
      </p>
    </component>
  </div>
  <div v-else-if="variant === 'payment-totals'" class="payment-totals-state" :data-state="state">
    <slot name="error" />
    <p v-if="state === 'error'" class="sr-only">Итоги оплат недоступны.</p>
    <div class="payment-totals">
      <UiCard
        v-for="(label, index) in ['Подтверждено', 'Из них возвращено']"
        :key="label"
        :padded="false"
        class="state-card metric-card payment-total"
        :class="{ accent: index === 1 }"
        ><p class="metric-label">
          {{ label }}<template v-if="index === 0 && currency"> · {{ currency }}</template>
        </p>
        <Placeholder class="placeholder metric-value" /><Placeholder
          class="placeholder metric-hint"
      /></UiCard>
    </div>
  </div>
  <div v-else class="payment-journal" :data-state="state">
    <div class="payments-header" aria-hidden="true">
      <span>Клиент</span><span>Связь с риском</span><span>Дата и время</span><span>Сумма</span
      ><span>Действия</span>
    </div>
    <slot name="error" />
    <div v-if="state === 'loading'" class="payment-rows" aria-hidden="true">
      <div v-for="row in 4" :key="row" class="payment-row">
        <div class="payment-person">
          <Placeholder class="placeholder payment-title" /><Placeholder
            class="placeholder payment-service"
          />
        </div>
        <Placeholder class="placeholder payment-amount" /><Placeholder
          class="placeholder payment-date"
        /><Placeholder class="placeholder payment-attribution" /><Placeholder
          class="placeholder payment-links"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  display: block;
  max-width: 100%;
  flex-shrink: 0;
  border-radius: 4px;
  background-color: #e1e7f0;
}
.unavailable-value {
  background: transparent;
  color: var(--color-secondary);
}
.state-card {
  padding: 20px;
  border: 0;
  border-radius: 24px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px #3c587d0d;
  min-width: 0;
}
h2 {
  font-size: 24px;
  line-height: 30px;
  font-weight: 600;
}
h3 {
  font-size: 20px;
  line-height: 28px;
  font-weight: 600;
  overflow-wrap: normal;
}
.description,
.note,
.metric-label {
  color: var(--color-secondary);
}
.description,
.metric-label {
  font-size: 13px;
  line-height: 19px;
}
.note {
  font-size: 12px;
  line-height: 18px;
}
.loading-overview,
.quality-loading,
.precision-state-content,
.risk-table-card,
.payment-totals-state {
  display: grid;
  min-width: 0;
  gap: 16px;
}
.revenue-layout {
  display: grid;
  gap: 20px;
}
.chart-card,
.confirmed-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 370px;
}
.hero-value {
  width: 180px;
  height: 40px;
}
.chart-space {
  height: 180px;
  padding: 24px 12px 12px;
}
.chart-placeholder {
  width: 100%;
  height: 144px;
}
.days-button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  align-self: flex-start;
  font-size: 15px;
  line-height: 22px;
  color: var(--color-secondary);
  opacity: 0.45;
}
.arrow-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}
.attribution-bar {
  width: 100%;
  height: 12px;
  margin: 12px 0 8px;
}
.attribution-row {
  padding: 16px 0;
  border-bottom: 1px solid var(--color-line);
}
.attribution-row:last-child {
  border-bottom: 0;
}
.attribution-row dt {
  font-size: 14px;
  line-height: 20px;
}
.attribution-row dd {
  margin-top: 4px;
}
.overview-risk-section {
  display: grid;
  gap: 12px;
  margin: 8px 0;
}
.overview-risks,
.event-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.metric-card,
.event-metrics .quality-metric {
  min-height: 122px;
  display: grid;
  align-content: start;
  gap: 8px;
}
.metric-value {
  width: 120px;
  height: 32px;
}
.metric-hint {
  width: 160px;
  height: 19px;
}
.activity-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.activity-group:last-child {
  grid-column: 1 / -1;
}
.activity-group dl {
  display: grid;
  gap: 10px;
  margin-top: 16px;
}
.activity-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px;
  align-items: center;
  gap: 16px;
}
.activity-row dt {
  font-size: 15px;
  line-height: 22px;
}
.activity-row dd {
  min-width: 0;
}
.activity-value {
  width: 22px;
  height: 22px;
  margin-left: auto;
}
.activity-group .note {
  margin-top: 16px;
}
.estimates-card {
  display: grid;
  gap: 16px;
}
.estimates-grid {
  display: grid;
  gap: 12px;
}
.estimates-grid > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.estimates-grid dt {
  font-size: 14px;
  line-height: 20px;
  color: var(--color-secondary);
}
.estimates-grid .metric-value {
  width: 100px;
  height: 30px;
}
.estimate-unknown {
  width: 180px;
  height: 19px;
}
.accent {
  background: var(--color-analytics-accent-surface);
}
.quality-metrics {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.quality-metric {
  padding: 12px 16px;
  min-width: 0;
  display: grid;
  gap: 4px;
  border-radius: 12px;
  background: #f3f5f9;
}
.quality-metric.accent {
  background: var(--color-analytics-accent-surface);
}
.event-metrics .quality-metric {
  padding: 16px 20px;
  border-radius: 24px;
  background: var(--color-paper);
}
.event-metrics .quality-metric.accent {
  background: var(--color-analytics-accent-surface);
}
.precision-metrics .metric-value {
  height: 30px;
}
.precision-metrics .metric-hint {
  width: 80px;
  height: 18px;
}
.quality-table-header,
.quality-type {
  display: grid;
  grid-template-columns: minmax(0, 2.4fr) repeat(4, minmax(0, 1fr));
  align-items: center;
  gap: 8px;
  padding: 12px;
}
.quality-table-header {
  background: #f3f5f9;
  border-radius: 8px;
  font-size: 12px;
  line-height: 18px;
}
.quality-table-header span:not(:first-child) {
  text-align: right;
}
.quality-type {
  border-bottom: 1px solid var(--color-line);
  min-width: 0;
}
.quality-type h3 {
  font-size: 14px;
  line-height: 20px;
  font-weight: 400;
}
.quality-type dl,
.quality-type dl > div {
  display: contents;
}
.quality-type dt {
  display: none;
}
.type-value {
  width: 40px;
  height: 18px;
  margin-left: auto;
}
.precision-header {
  display: none;
}
.precision-types .quality-type {
  display: block;
  padding: 16px 4px;
}
.precision-types h3 {
  margin-bottom: 12px;
}
.precision-types dl {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
.precision-types dl > div {
  display: block;
}
.precision-types dt {
  display: block;
  font-size: 12px;
  line-height: 18px;
  color: var(--color-secondary);
}
.precision-types .type-value {
  margin: 4px 0 0;
}
.precision-basis {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.precision-basis .placeholder {
  width: 80px;
  height: 18px;
}
.payment-totals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.payment-journal {
  min-width: 0;
}
.payments-header {
  display: grid;
  grid-template-columns: 1fr 1fr;
  background: #f3f5f9;
  border-radius: 8px;
  padding: 12px;
  font-size: 13px;
  line-height: 19px;
}
.payments-header span:not(:first-child):not(:nth-child(4)) {
  display: none;
}
.payments-header span:nth-child(4) {
  text-align: right;
}
.payment-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px 16px;
  padding: 16px 12px;
  border-bottom: 1px solid var(--color-line);
}
.payment-person {
  display: grid;
  gap: 4px;
  grid-column: 1;
  grid-row: 1 / 3;
}
.payment-title,
.payment-service,
.payment-attribution {
  width: 140px;
  height: 18px;
}
.payment-amount {
  grid-column: 2;
  grid-row: 1;
  width: 100px;
  height: 22px;
  margin-left: auto;
}
.payment-date {
  grid-column: 2;
  grid-row: 2;
  width: 100px;
  height: 18px;
  margin-left: auto;
}
.payment-attribution {
  grid-column: 1 / -1;
  grid-row: 3;
}
.payment-links {
  grid-column: 1 / -1;
  grid-row: 4;
  width: 160px;
  height: 22px;
  margin-top: 8px;
}
@media (min-width: 1200px) {
  .revenue-layout {
    grid-template-columns: minmax(0, 664fr) minmax(0, 424fr);
  }
  .overview-risks,
  .event-metrics,
  .precision-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .activity-grid,
  .estimates-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .activity-group:last-child {
    grid-column: auto;
  }
  .estimates-grid > div {
    display: block;
  }
  .estimates-grid dd {
    margin-top: 8px;
  }
  .precision-header,
  .precision-types .quality-type {
    display: grid;
    grid-template-columns: minmax(0, 2.5fr) repeat(5, minmax(0, 0.7fr)) minmax(0, 2fr);
    gap: 12px;
  }
  .precision-types .quality-type {
    padding: 12px;
  }
  .precision-types h3 {
    margin: 0;
  }
  .precision-types dl,
  .precision-types dl > div {
    display: contents;
  }
  .precision-types dt {
    display: none;
  }
  .precision-types .type-value {
    margin: 0 0 0 auto;
  }
  .precision-basis {
    display: block;
    margin: 0;
  }
  .precision-basis .placeholder + .placeholder {
    margin-top: 4px;
  }
  .payments-header,
  .payment-row {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1.75fr) minmax(0, 1.45fr) minmax(0, 1fr) minmax(
        0,
        1.9fr
      );
    gap: 16px;
  }
  .payments-header span:not(:first-child):not(:nth-child(4)) {
    display: block;
  }
  .payment-row {
    min-height: 80px;
    align-items: center;
  }
  .payment-person {
    grid-row: 1;
  }
  .payment-attribution {
    grid-column: 2;
    grid-row: 1;
  }
  .payment-date {
    grid-column: 3;
    grid-row: 1;
    margin: 0;
  }
  .payment-amount {
    grid-column: 4;
    grid-row: 1;
  }
  .payment-links {
    grid-column: 5;
    grid-row: 1;
    width: 100px;
    margin: 0;
  }
}
</style>
