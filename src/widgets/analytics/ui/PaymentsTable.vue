<script setup lang="ts">
/** Подтверждённые события: порядок и денежные факты приходят с сервера. */
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { formatAmount, formatDateTime, formatMoney, plural } from '@/shared/lib'
import { UiButton } from '@/shared/ui'
import arrow from './assets/arrow.svg?no-inline'
import type { Payment } from '@/entities/report'
import { useSessionStore } from '@/entities/session'

const props = defineProps<{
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
const route = useRoute()
const session = useSessionStore()
// Повтор события на границе cursor-страниц не должен создавать вторую запись.
const payments = computed(() => {
  const seen = new Set<string>()
  return props.items.filter((payment) => {
    if (seen.has(payment.eventId)) return false
    seen.add(payment.eventId)
    return true
  })
})
const attribution = {
  RECOVERED: 'После работы с риском',
  ORGANIC: 'Без связи с риском',
  UNKNOWN: 'Связь не определена',
} as const

function paymentAmount(payment: Payment): string {
  if (payment.currency === 'RUB') return formatMoney(payment.amount, payment.currency) ?? '—'
  const amount = formatAmount(payment.amount)
  return amount === null ? '—' : `${amount}\u00a0${payment.currency}`
}

/** Wrap only between thousands groups; the fractional group stays with its currency. */
function amountGroups(payment: Payment): string[] {
  const parts = paymentAmount(payment).split('\u00a0')
  if (parts.length < 2) return parts
  const currency = parts.pop()!
  const last = parts.pop()!
  return [...parts.map((part) => `${part}\u00a0`), `${last}\u00a0${currency}`]
}

function paymentDate(payment: Payment): string {
  const date = formatDateTime(payment.confirmedAt, props.timeZone)
  if (!date) return 'Дата не указана'
  try {
    const zone = new Intl.DateTimeFormat('ru-RU', {
      timeZone: props.timeZone,
      timeZoneName: 'short',
    })
      .formatToParts(new Date(payment.confirmedAt))
      .find((part) => part.type === 'timeZoneName')?.value
    const caption = props.timeZone === 'Europe/Moscow' && zone === 'GMT+3' ? 'МСК' : zone
    return caption ? `${date} · ${caption}` : date
  } catch {
    return `${date} · UTC`
  }
}

function continueList(): void {
  if (props.loadingMore) return
  if (props.invalidCursor) emit('reset')
  else emit('more')
}
</script>

<template>
  <div class="payments-table">
    <div class="payments-header" aria-hidden="true">
      <span>Клиент</span><span>Связь с риском</span><span>Дата и время</span><span>Сумма</span
      ><span>Действия</span>
    </div>

    <p v-if="payments.length === 0" class="payments-empty">Подтверждённых оплат за период нет.</p>
    <template v-else>
      <ul class="payments-list" aria-label="Подтверждённые оплаты">
        <li
          v-for="payment in payments"
          :id="`payment-${payment.eventId}`"
          :key="payment.eventId"
          class="payment"
          :data-event-id="payment.eventId"
          :data-payment-id="payment.eventId"
          tabindex="-1"
        >
          <div class="payment-person">
            <p class="payment-title">{{ payment.contactDisplayName ?? 'Клиент без имени' }}</p>
            <p class="payment-service">{{ payment.serviceName ?? 'Услуга не указана' }}</p>
          </div>
          <p class="payment-amount">
            <span
              v-for="(part, index) in amountGroups(payment)"
              :key="index"
              class="amount-group"
              >{{ part }}</span
            >
          </p>
          <time :datetime="payment.confirmedAt" class="payment-date">
            {{ paymentDate(payment) }}
          </time>
          <p class="payment-attribution">{{ attribution[payment.attribution] }}</p>
          <div
            v-if="
              (payment.riskId && session.can('risks.read')) ||
              (payment.conversationId && session.can('conversation.read'))
            "
            class="payment-links"
          >
            <RouterLink
              v-if="payment.riskId && session.can('risks.read')"
              :to="{
                name: 'risk',
                params: { riskId: payment.riskId },
                query: { returnTo: route.fullPath },
              }"
              :aria-label="`Открыть риск · ${payment.contactDisplayName ?? 'Клиент без имени'}`"
              class="payment-link payment-link-risk"
              :data-payment-link="`${payment.eventId}:risk`"
              @click="emit('navigate', { eventId: payment.eventId, link: 'risk' })"
            >
              Открыть риск <span class="arrow-slot"><img :src="arrow" alt="" /></span>
            </RouterLink>
            <RouterLink
              v-if="payment.conversationId && session.can('conversation.read')"
              :to="{
                name: 'conversation',
                params: { conversationId: payment.conversationId },
                query: { returnTo: route.fullPath },
              }"
              :aria-label="`Открыть переписку · ${payment.contactDisplayName ?? 'Клиент без имени'}`"
              class="payment-link payment-link-conversation"
              :data-payment-link="`${payment.eventId}:conversation`"
              @click="emit('navigate', { eventId: payment.eventId, link: 'conversation' })"
            >
              Открыть переписку <span class="arrow-slot"><img :src="arrow" alt="" /></span>
            </RouterLink>
          </div>
        </li>
      </ul>
      <div class="payments-continuation">
        <p v-if="invalidCursor" role="alert">
          Список изменился. Обновите список, чтобы продолжить.
        </p>
        <p v-else-if="nextError" role="alert">
          Не удалось загрузить следующие оплаты. Показанные записи сохранены.
        </p>
        <UiButton
          v-if="hasMore || invalidCursor || nextError"
          class="payments-more"
          variant="secondary"
          :loading="loadingMore"
          @click="continueList"
        >
          {{
            loadingMore
              ? 'Загружаем…'
              : invalidCursor
                ? 'Обновить список'
                : nextError
                  ? 'Повторить'
                  : 'Показать ещё'
          }}
        </UiButton>
        <p v-else>Все оплаты загружены.</p>
        <p class="payments-count" role="status" aria-live="polite" aria-atomic="true">
          <span v-if="loadingMore">Загружаем следующие оплаты. </span>
          Загружено {{ payments.length }}
          {{ plural(payments.length, 'оплата', 'оплаты', 'оплат') }}. Суммы показаны в исходной
          валюте.
        </p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.payments-table {
  min-width: 0;
}
.payments-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.payment {
  display: grid;
  min-width: 0;
  align-content: start;
  overflow-wrap: anywhere;
}
.payment-title {
  font-weight: 600;
}
.payment-service {
  margin-top: 4px;
  color: #565b64;
}
.amount-group {
  display: inline-block;
  white-space: nowrap;
}
.payment-amount {
  overflow-wrap: normal;
  word-break: normal;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.payment-date {
  color: #565b64;
}
.payment-links {
  display: flex;
  flex-wrap: wrap;
}
.payment-link {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  border-radius: 9px;
  text-align: center;
}
.payment-link-risk {
  width: 124px;
}
.payment-link-conversation {
  width: 162px;
}
.payment-link:hover {
  background: #eff5ff;
  text-decoration: underline;
}
.payment-link:active {
  background: #dcecff;
}
.payment-link:focus-visible,
.payment:focus-visible {
  outline: 2px solid #0071e3;
  outline-offset: 2px;
}
.payments-continuation {
  display: flex;
  margin-top: 16px;
  font-size: 15px;
  line-height: 22px;
}
.payments-more {
  max-width: 100%;
}
.payments-count {
  color: #565b64;
  font-size: 12px;
  line-height: 18px;
}
.payments-empty {
  padding-block: 32px;
  color: #565b64;
  font-size: 15px;
  line-height: 22px;
}
@media (min-width: 1280px) {
  .payment {
    grid-template-rows: auto auto;
  }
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
.payments-list {
  display: block;
}
.payment {
  position: relative;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  padding: 16px 12px;
  background: transparent;
  border-radius: 0;
  border-bottom: 1px solid var(--color-line);
  gap: 8px 16px;
}
.payment-title {
  font-size: 15px;
  line-height: 22px;
}
.payment-service {
  font-size: 13px;
  line-height: 19px;
}
.payment-person {
  grid-column: 1;
  grid-row: 1 / 3;
}
.payment-amount {
  grid-column: 2;
  grid-row: 1;
  text-align: right;
  font-size: 15px;
  line-height: 22px;
  color: var(--color-ink);
}
.payment-date {
  grid-column: 2;
  grid-row: 2;
  text-align: right;
  font-size: 12px;
  line-height: 18px;
}
.payment-attribution {
  grid-column: 1 / -1;
  grid-row: 3;
  font-size: 14px;
  line-height: 20px;
  padding-top: 8px;
}
.payment-attribution::before {
  content: 'Связь с риском';
  display: inline-block;
  width: 40%;
  color: var(--color-secondary);
}
.payment-links {
  grid-column: 1 / -1;
  grid-row: 4;
  gap: 12px;
}
.payment-link {
  justify-content: start;
  min-height: 40px;
  width: auto;
  padding: 4px 0;
  font-size: 14px;
  line-height: 20px;
  color: var(--color-link, var(--color-brand));
}
.payment-link .arrow-slot {
  margin-left: 8px;
}
.payments-continuation {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
}
.payments-more {
  border-radius: 20px;
  min-height: 44px;
  width: 300px;
  font-size: 15px;
}
.payments-count {
  flex: 1;
  min-width: 100px;
}
@media (min-width: 1200px) {
  .payments-header,
  .payment {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1.75fr) minmax(0, 1.45fr) minmax(0, 1fr) minmax(
        0,
        1.9fr
      );
    gap: 16px;
  }
  .payments-header span:not(:first-child):not(:nth-child(4)) {
    display: block;
  }
  .payment {
    align-items: center;
    min-height: 80px;
  }
  .payment-person {
    grid-column: 1;
    grid-row: 1;
  }
  .payment-attribution {
    grid-column: 2;
    grid-row: 1;
    padding: 0;
  }
  .payment-attribution::before {
    display: none;
  }
  .payment-date {
    grid-column: 3;
    grid-row: 1;
    text-align: left;
  }
  .payment-amount {
    grid-column: 4;
    grid-row: 1;
  }
  .payment-links {
    grid-column: 5;
    grid-row: 1;
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .payment-link {
    min-height: 28px;
    font-size: 13px;
    line-height: 19px;
  }
  .payment-link .arrow-slot {
    display: none;
  }
}
.arrow-slot {
  display: inline-flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.arrow-slot img {
  flex-shrink: 0;
}
</style>
