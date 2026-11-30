<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { formatLongDateTime, parseInstant } from '@/shared/lib'
import { UiGlyph } from '@/shared/ui'
import arrow from './assets/arrow.svg?no-inline'
import arrowWhite from './assets/arrow-white.svg?no-inline'
import { RiskSeverityBadge, type RiskCardViewModel } from '@/entities/risk'

const props = withDefaults(
  defineProps<{
    card: RiskCardViewModel
    timeZone: string
    view?: 'tiles' | 'list'
    locationNames?: Record<string, string> | undefined
  }>(),
  { view: 'tiles', locationNames: () => ({}) },
)
const route = useRoute()
const location = computed(() =>
  props.card.locationId ? props.locationNames[props.card.locationId] : null,
)
const context = computed(() =>
  [props.card.serviceName ?? 'Услуга не уточнена', location.value].filter(Boolean).join(' · '),
)
const source = computed(() =>
  [
    props.card.providerLabel,
    props.card.channelName === props.card.providerLabel ? null : props.card.channelName,
  ]
    .filter(Boolean)
    .join(' · '),
)
const riskRoute = computed(() => ({
  name: 'risk',
  params: { riskId: props.card.id },
  ...(route?.path === '/radar' ? { query: { returnTo: route.fullPath } } : {}),
}))
const inProgress = computed(() => ['ACKNOWLEDGED', 'ACTED'].includes(props.card.status))
function dateFormatter(timeZone: string): Intl.DateTimeFormat {
  const options: Intl.DateTimeFormatOptions = {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }
  try {
    return new Intl.DateTimeFormat('ru-RU', options)
  } catch {
    return new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: 'UTC' })
  }
}
const compactDates = computed(() => dateFormatter(props.timeZone))
const dates = computed(() =>
  [
    { label: 'Срок по правилу', value: props.card.dueAt, empty: 'Не указан' },
    { label: 'Риск обнаружен', value: props.card.detectedAt, empty: 'Не указано' },
  ].map(({ label, value, empty }) => {
    const date = parseInstant(value)
    const short = date ? compactDates.value.format(date).replace(' в ', ', ') : null
    return {
      label,
      value,
      empty,
      full: date ? formatLongDateTime(date, props.timeZone) : null,
      short: props.timeZone === 'Europe/Moscow' ? short?.replace(/GMT\+3$/, 'МСК') : short,
    }
  }),
)
</script>

<template>
  <li :data-risk-id="card.id" class="min-w-0">
    <article
      :aria-labelledby="`risk-${card.id}-title`"
      :aria-describedby="`risk-${card.id}-reason`"
      class="risk-card"
      :class="view === 'list' ? 'risk-card-list' : 'risk-card-tile'"
    >
      <div class="risk-task">
        <div class="risk-meta flex flex-wrap items-center justify-between gap-2">
          <RiskSeverityBadge :severity="card.severity" />
          <span
            :class="['risk-status text-sm font-medium', inProgress ? 'text-brand' : 'text-ink']"
            >{{ card.statusLabel }}</span
          >
        </div>
        <h3
          :id="`risk-${card.id}-title`"
          class="text-xl leading-[26px] font-semibold break-words text-ink"
        >
          {{ card.typeLabel }}
        </h3>
        <p :id="`risk-${card.id}-reason`" class="sr-only">{{ card.reason }}</p>
      </div>
      <div class="risk-timing">
        <UiGlyph v-if="view === 'tiles'" name="clock" class="size-3.5 shrink-0 text-muted" />
        <dl class="risk-dates flex flex-wrap gap-x-5 gap-y-2 text-xs leading-[18px]">
          <div v-for="date in dates" :key="date.label">
            <dt>{{ date.label }}</dt>
            <dd>
              <span v-if="view === 'tiles'" aria-hidden="true"> · </span>
              <time
                v-if="date.full"
                :datetime="date.value"
                :title="view === 'tiles' ? date.full : undefined"
              >
                <template v-if="view === 'tiles'">
                  <span aria-hidden="true">{{ date.short }}</span>
                  <span class="sr-only">{{ date.full }}</span>
                </template>
                <template v-else>{{ date.full }}</template>
              </time>
              <span v-else>{{ view === 'tiles' ? 'Нет данных' : date.empty }}</span>
            </dd>
          </div>
        </dl>
      </div>
      <div
        class="risk-context flex min-w-0 flex-col gap-1 rounded-2xl bg-panel px-3 py-2 text-base leading-[22px] text-ink"
      >
        <p class="risk-contact font-semibold break-words">{{ card.contactName }}</p>
        <p class="break-words">{{ context }}</p>
        <p v-if="source" :class="view === 'tiles' && location ? 'sr-only' : 'break-words'">
          {{ source }}
        </p>
        <blockquote v-if="card.lastMessage" class="break-words">
          <template v-if="card.lastMessage.preview">«{{ card.lastMessage.preview }}»</template>
          <template v-else>сообщение без текста</template>
        </blockquote>
      </div>
      <div class="risk-action flex flex-wrap items-end justify-between gap-3">
        <RouterLink
          :to="riskRoute"
          :aria-label="`Разобрать риск: ${card.contactName}`"
          class="risk-open inline-flex min-h-11 items-center gap-1 font-semibold text-link hover:underline"
        >
          Разобрать
          <span class="inline-flex size-5 items-center justify-center">
            <picture class="contents">
              <source
                :media="view === 'tiles' ? '(min-width: 768px)' : '(max-width: 767px)'"
                :srcset="arrowWhite"
              />
              <img :src="arrow" alt="" />
            </picture>
          </span>
        </RouterLink>
        <div class="risk-amount min-w-0 text-right">
          <p class="text-sm leading-5 text-ink">
            {{ card.potential ? 'Потенциал сделки' : 'Сумма сделки' }}
          </p>
          <p class="text-[22px] leading-7 font-semibold text-ink tabular-nums">
            {{ card.potential ?? 'Неизвестна' }}
          </p>
        </div>
      </div>
      <dl v-if="card.actionsCount || card.outcomeLabel" class="sr-only">
        <template v-if="card.actionsCount"
          ><dt>Действий</dt>
          <dd>{{ card.actionsCount }}</dd></template
        >
        <template v-if="card.outcomeLabel"
          ><dt>Последний исход</dt>
          <dd>{{ card.outcomeLabel }}</dd></template
        >
      </dl>
    </article>
  </li>
</template>

<style scoped>
.risk-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 20px;
  border-radius: 24px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px #3c587d0e;
}
.risk-task {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
}
.risk-context {
  overflow-wrap: anywhere;
}
.risk-card-tile {
  gap: 14px;
}
.risk-card-tile .risk-task {
  display: contents;
}
.risk-card-tile .risk-meta {
  min-height: 26px;
}
.risk-card-tile .risk-status {
  font-size: 15px;
  line-height: 22px;
  font-weight: 400;
}
.risk-card-tile .risk-timing {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: -10px;
}
.risk-card-tile .risk-dates {
  display: block;
  min-width: 0;
  font-size: 15px;
  line-height: 22px;
  overflow-wrap: anywhere;
}
.risk-card-tile .risk-dates dt,
.risk-card-tile .risk-dates dd {
  display: inline;
}
.risk-card-list .risk-dates dt {
  color: var(--color-muted);
}
.risk-card-tile .risk-context {
  padding: 12px;
  line-height: 22px;
}
.risk-card-tile .risk-contact {
  font-size: 15px;
}
.risk-card-tile .risk-context blockquote {
  margin-top: 4px;
}
.risk-card-tile .risk-action {
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.risk-card-tile .risk-amount {
  flex: 1;
  overflow-wrap: anywhere;
}
.risk-card-tile .risk-amount > p:first-child {
  margin-bottom: 4px;
  font-size: 15px;
  line-height: 22px;
}
.risk-card-tile .risk-open {
  flex-shrink: 0;
  justify-content: center;
  gap: 12px;
  padding-inline-end: 16px;
  font-size: 15px;
  line-height: 22px;
}
@media (min-width: 768px) {
  .risk-card-tile .risk-open {
    border-radius: 20px;
    background: var(--color-brand);
    color: #fff;
    padding-inline-start: 16px;
  }
  .risk-card-tile .risk-open:hover {
    background: var(--color-brand-dark);
    text-decoration: none;
  }
  .risk-card-tile .risk-action {
    flex-direction: row-reverse;
  }
  .risk-card-tile .risk-amount {
    text-align: left;
  }
  .risk-card-list {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    grid-template-areas: 'task context' 'action context' 'timing timing';
    align-items: center;
    gap: 0 24px;
    padding: 12px 20px;
  }
  .risk-card-list .risk-task {
    grid-area: task;
    align-self: end;
    gap: 4px;
  }
  .risk-card-list .risk-action {
    grid-area: action;
    align-self: start;
    margin-top: 4px;
  }
  .risk-card-list .risk-timing {
    grid-area: timing;
    margin-top: 24px;
  }
  .risk-card-list .risk-context {
    grid-area: context;
    gap: 0;
    font-size: 15px;
  }
}
@media (min-width: 1024px) {
  .risk-card-tile {
    gap: 12px;
  }
  .risk-card-tile .risk-timing {
    margin-top: -8px;
  }
  .risk-card-tile .risk-context {
    padding-bottom: 4px;
  }
  .risk-card-tile .risk-open {
    min-height: 40px;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .risk-card-list {
    grid-template-columns: minmax(0, 8fr) minmax(0, 7fr);
    column-gap: 16px;
    padding: 16px;
  }
  .risk-card-list .risk-timing {
    margin-top: 16px;
  }
  .risk-card-list .risk-context {
    padding-block: 10px;
    font-size: 15px;
    line-height: 21px;
  }
  .risk-card-list .risk-context > p:nth-child(2) {
    margin-top: 2px;
  }
  .risk-card-list .risk-context > blockquote {
    margin-top: 6px;
    font-size: 14px;
    line-height: 20px;
  }
  .risk-card-list .risk-open > span {
    display: none;
  }
  .risk-card-list .risk-action {
    gap: 0;
    flex-wrap: nowrap;
  }
  .risk-card-list .risk-action > div > p:first-child {
    font-size: 12px;
    line-height: 18px;
  }
  .risk-card-list .risk-action > div > p:last-child {
    font-size: 20px;
    line-height: 26px;
  }
}
@media (max-width: 767px) {
  .risk-card-list .risk-task {
    display: contents;
  }
  .risk-card-list .risk-context {
    order: 3;
  }
  .risk-card-list .risk-action {
    order: 4;
    flex-direction: column-reverse;
    align-items: stretch;
  }
  .risk-card-list .risk-action > div {
    text-align: left;
  }
  .risk-card-list .risk-open {
    justify-content: center;
    border-radius: 20px;
    background: var(--color-brand);
    color: white;
    padding: 8px 12px;
  }
}
</style>
