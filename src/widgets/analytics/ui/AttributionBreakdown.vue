<script setup lang="ts">
import { computed } from 'vue'
import { formatMoney, plural } from '@/shared/lib'
import type { AnalyticsAttributionSplit } from '@/entities/report'

const props = defineProps<{ attribution: AnalyticsAttributionSplit[]; currency: string }>()
const captions: Record<AnalyticsAttributionSplit['type'], string> = {
  RECOVERED: 'После работы с риском',
  ORGANIC: 'Без связи с риском',
  UNKNOWN: 'Связь не определена',
}
const shares = computed(() => {
  const amounts = props.attribution.map((row) => Number(row.amount))
  const total = amounts.reduce((sum, amount) => sum + amount, 0)
  return total > 0 ? amounts.map((amount) => (amount / total) * 100) : amounts.map(() => 0)
})
</script>

<template>
  <div class="attribution-bar" aria-hidden="true">
    <span
      v-for="(row, index) in attribution"
      :key="row.type"
      :class="row.type.toLowerCase()"
      :style="{ width: `${shares[index]}%` }"
    />
  </div>
  <dl class="attribution">
    <div
      v-for="row in attribution"
      :key="row.type"
      class="attribution-row"
      :class="{ unknown: row.type === 'UNKNOWN' }"
    >
      <dt><span class="recovered-dot" aria-hidden="true" />{{ captions[row.type] }}</dt>
      <dd>
        <span data-testid="attribution-amount">{{ formatMoney(row.amount, currency) ?? '—' }}</span>
        <span class="attribution-count"
          >{{ row.count }} {{ plural(row.count, 'оплата', 'оплаты', 'оплат') }}</span
        >
      </dd>
    </div>
  </dl>
</template>

<style scoped>
dt {
  display: flex;
  align-items: center;
  gap: 8px;
}
.recovered-dot {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--color-brand);
}
.unknown dt {
  color: var(--color-secondary);
}
dd {
  color: var(--color-secondary);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.attribution-bar {
  display: flex;
  height: 12px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--color-line);
  margin-bottom: 16px;
}
.attribution-bar .recovered {
  background: var(--color-brand);
}
.attribution-bar .organic {
  background: var(--color-secondary);
}
.attribution-bar .unknown {
  background: var(--color-line);
}
.attribution-row {
  position: relative;
  padding: 16px 0 16px 16px;
  border-top: 0;
  border-bottom: 1px solid var(--color-line);
}
.attribution-row:first-child {
  padding-top: 0;
}
.attribution-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}
dt {
  font-size: 14px;
  line-height: 20px;
  padding-right: 120px;
  min-height: 22px;
}
.recovered-dot {
  position: absolute;
  left: 0;
  top: 22px;
}
.attribution-row:first-child .recovered-dot {
  top: 6px;
}
.attribution-row:nth-child(2) .recovered-dot {
  background: var(--color-secondary);
}
.unknown .recovered-dot {
  background: var(--color-line);
}
dd {
  margin-top: 4px;
  font-size: 13px;
  line-height: 19px;
}
[data-testid='attribution-amount'] {
  position: absolute;
  right: 0;
  top: 16px;
  color: var(--color-ink);
  font-weight: 600;
  font-size: 15px;
  line-height: 22px;
}
.attribution-row:first-child [data-testid='attribution-amount'] {
  top: 0;
}
</style>
