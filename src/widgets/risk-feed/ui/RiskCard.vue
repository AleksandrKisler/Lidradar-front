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
function timestamp(value: string | null): string | null {
  const date = parseInstant(value)
  return date ? formatLongDateTime(date, props.timeZone) : null
}
const due = computed(() => timestamp(props.card.dueAt))
const detected = computed(() => timestamp(props.card.detectedAt))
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
        <div class="flex flex-wrap items-center justify-between gap-2">
          <RiskSeverityBadge :severity="card.severity" />
          <span :class="['text-sm font-medium', inProgress ? 'text-brand' : 'text-ink']">{{
            card.statusLabel
          }}</span>
        </div>
        <h3
          :id="`risk-${card.id}-title`"
          class="text-xl leading-[26px] font-semibold break-words text-ink"
        >
          {{ card.typeLabel }}
        </h3>
        <p
          :id="`risk-${card.id}-reason`"
          class="risk-reason"
          :class="
            view === 'list'
              ? 'sr-only'
              : 'flex items-start gap-2 text-[15px] leading-[22px] text-ink'
          "
        >
          <UiGlyph name="clock" class="mt-0.5 size-4 shrink-0" />{{ card.reason }}
        </p>
        <div class="risk-action flex flex-wrap items-end justify-between gap-3">
          <RouterLink
            :to="riskRoute"
            :aria-label="`Разобрать риск: ${card.contactName}`"
            class="risk-open inline-flex min-h-11 items-center gap-1 font-semibold text-link hover:underline"
          >
            Разобрать
            <span class="inline-flex size-5 items-center justify-center">
              <picture class="contents">
                <source media="(max-width: 767px)" :srcset="arrowWhite" />
                <img :src="arrow" alt="" />
              </picture>
            </span>
          </RouterLink>
          <div class="text-right">
            <p class="text-sm leading-5 text-ink">
              {{ card.potential ? 'Потенциал сделки' : 'Сумма сделки' }}
            </p>
            <p class="text-[22px] leading-7 font-semibold text-ink tabular-nums">
              {{ card.potential ?? 'Неизвестна' }}
            </p>
          </div>
        </div>
      </div>
      <div
        class="risk-context flex min-w-0 flex-col gap-1 rounded-2xl bg-panel px-3 py-2 text-base leading-[22px] text-ink"
      >
        <p class="font-semibold break-words">{{ card.contactName }}</p>
        <p class="break-words">{{ context }}</p>
        <p v-if="source" class="break-words">{{ source }}</p>
        <blockquote v-if="card.lastMessage" class="break-words">
          <template v-if="card.lastMessage.preview">«{{ card.lastMessage.preview }}»</template>
          <template v-else>сообщение без текста</template>
        </blockquote>
      </div>
      <dl class="risk-dates flex flex-wrap gap-x-5 gap-y-2 text-xs leading-[18px]">
        <div>
          <dt class="text-muted">Срок по правилу</dt>
          <dd>
            <time v-if="due" :datetime="card.dueAt">{{ due }}</time
            ><span v-else>Не указан</span>
          </dd>
        </div>
        <div>
          <dt class="text-muted">Риск обнаружен</dt>
          <dd>
            <time v-if="detected" :datetime="card.detectedAt">{{ detected }}</time
            ><span v-else>Не указано</span>
          </dd>
        </div>
      </dl>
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
.risk-card-tile .risk-action {
  order: 4;
}
@media (min-width: 768px) {
  .risk-card-list {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    align-items: center;
    gap: 24px;
    padding: 12px 20px;
  }
  .risk-card-list .risk-dates {
    grid-column: 1 / -1;
  }
  .risk-card-list .risk-task {
    gap: 4px;
  }
  .risk-card-list .risk-context {
    gap: 0;
    font-size: 15px;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .risk-card-list {
    grid-template-columns: minmax(0, 8fr) minmax(0, 7fr);
    gap: 16px;
    padding: 16px;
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
  .risk-task {
    display: contents;
  }
  .risk-context {
    order: 3;
  }
  .risk-action {
    order: 4;
    flex-direction: column-reverse;
    align-items: stretch;
  }
  .risk-action > div {
    text-align: left;
  }
  .risk-open {
    justify-content: center;
    border-radius: 20px;
    background: var(--color-brand);
    color: white;
    padding: 8px 12px;
  }
}
</style>
