<script setup lang="ts">
import { computed } from 'vue'
import { formatMoney, plural } from '@/shared/lib'
import { UiCard } from '@/shared/ui'
import type { AnalyticsSummary } from '@/entities/report'
import StatCard from './StatCard.vue'

const props = defineProps<{ summary: AnalyticsSummary }>()
const number = (value: number) => value.toLocaleString('ru-RU')
const groups = computed(() => [
  {
    title: 'Сообщения',
    rows: [
      { label: 'Всего', value: number(props.summary.messages.total) },
      { label: 'Входящие', value: number(props.summary.messages.incoming) },
      { label: 'Исходящие', value: number(props.summary.messages.outgoing) },
      { label: 'Новые переписки', value: number(props.summary.messages.conversations) },
    ],
    hint: 'Сообщения — по дате отправки. Новые переписки — по первому сообщению.',
  },
  {
    title: 'Сделки',
    rows: [
      { label: 'Создано', value: number(props.summary.opportunities.created) },
      { label: 'Переход в запись', value: number(props.summary.opportunities.booked) },
      { label: 'Выиграно', value: number(props.summary.opportunities.won) },
      { label: 'Потеряно', value: number(props.summary.opportunities.lost) },
    ],
    hint: 'События за период могут относиться к сделкам, созданным ранее.',
  },
  {
    title: 'Записанные исходы',
    rows: [
      { label: 'Запись', value: number(props.summary.outcomes.booked) },
      { label: 'Оплачено', value: number(props.summary.outcomes.paid) },
      { label: 'Потеря', value: number(props.summary.outcomes.lost) },
    ],
    hint: 'Исход «Оплачено» сам по себе не подтверждает выручку.',
  },
])
const estimates = computed(() => {
  const revenue = props.summary.revenue
  const known = revenue.atRiskOpportunities - revenue.atRiskUnknownAmountOpportunities
  return [
    {
      label: 'Открытые сделки, созданные в периоде',
      value: formatMoney(revenue.potential, revenue.currency) ?? '—',
    },
    { label: 'Сделки с активным риском', value: number(revenue.atRiskOpportunities) },
    {
      label: 'Известная оценка сделок с риском',
      value:
        known === 0 && revenue.atRiskOpportunities > 0
          ? 'Сумма не определена'
          : (formatMoney(revenue.atRiskPotential, revenue.currency) ?? '—'),
    },
  ]
})
</script>

<template>
  <div class="activity">
    <div class="activity-grid">
      <StatCard v-for="group in groups" :key="group.title" v-bind="group" />
    </div>
    <UiCard as="section" :padded="false" class="estimates" aria-label="Оценки сделок">
      <h3>Оценки сделок</h3>
      <p class="estimates-intro">
        Оценки не являются выручкой и не входят в подтверждённые оплаты.
      </p>
      <dl class="estimate-grid">
        <div v-for="estimate in estimates" :key="estimate.label">
          <dt>{{ estimate.label }}</dt>
          <dd>{{ estimate.value }}</dd>
        </div>
      </dl>
      <p class="note" data-testid="unknown-estimates">
        <template v-if="summary.revenue.atRiskUnknownAmountOpportunities > 0"
          >Ещё {{ summary.revenue.atRiskUnknownAmountOpportunities }}
          {{
            plural(summary.revenue.atRiskUnknownAmountOpportunities, 'сделка', 'сделки', 'сделок')
          }}
          с риском без оценки. Их суммы в итог не включены.</template
        >
        <template v-else>Сделок с риском без оценки: 0.</template>
      </p>
      <p class="note">
        Сделка с несколькими рисками учитывается один раз. Оценка — на текущий момент.
      </p>
    </UiCard>
  </div>
</template>

<style scoped>
.activity {
  display: grid;
  min-width: 0;
}
.activity-grid {
  display: grid;
  border-color: var(--color-analytics-line);
}
.activity-grid > :deep(section + section) {
  border-left: 1px solid var(--color-line);
}
h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
}
.estimates-intro {
  color: var(--color-secondary);
}
.estimate-grid {
  display: grid;
  margin-top: 16px;
}
dt {
  color: var(--color-secondary);
}
dd {
  font-weight: 600;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.note {
  color: var(--color-secondary);
}
@media (max-width: 599px) {
  .activity-grid > :deep(section + section) {
    border-left: 0;
    border-top: 1px solid var(--color-line);
  }
}
.activity {
  gap: 20px;
}
.activity-grid {
  gap: 20px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  overflow: visible;
}
.activity-grid > :deep(section) {
  background: var(--color-paper);
  border: 0;
  border-radius: 24px;
  padding: 20px;
  box-shadow: 0 4px 16px #3c587d0d;
}
.activity-grid > :deep(section:last-child) {
  grid-column: 1 / -1;
}
.activity-grid :deep(dl) {
  gap: 10px;
}
.estimates {
  border: 0;
  border-radius: 24px;
  padding: 20px;
  box-shadow: 0 4px 16px #3c587d0d;
}
.estimates-intro {
  margin-top: 6px;
  font-size: 13px;
  line-height: 19px;
}
.estimate-grid {
  padding-top: 0;
  border: 0;
  gap: 12px;
  grid-template-columns: 1fr;
}
.estimate-grid > div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: baseline;
}
dt {
  min-height: 0;
  font-size: 14px;
  line-height: 20px;
}
dd {
  margin-top: 0;
  font-size: 24px;
  line-height: 30px;
}
.note {
  margin-top: 16px;
  font-size: 13px;
  line-height: 19px;
}
.note + .note {
  margin-top: 0;
}
@media (min-width: 1200px) {
  .activity-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .activity-grid > :deep(section:last-child) {
    grid-column: auto;
  }
  .estimate-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }
  .estimate-grid > div {
    display: block;
  }
  dd {
    margin-top: 8px;
  }
}
</style>
