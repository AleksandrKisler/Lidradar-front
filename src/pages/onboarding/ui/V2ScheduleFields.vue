<script setup lang="ts">
/** Локальный V2-вид: тот же controlled days/validation contract, без сетевых команд. */
import { computed } from 'vue'
import { readTimeInput, UiIcon } from '@/shared/ui'
import { WEEKDAYS, weekIssues, type DayDraft } from '@/entities/location'

const props = defineProps<{
  days: readonly DayDraft[]
  errors: Readonly<Record<number, string>>
  /** Поля недоступны: точки нет, идёт загрузка или команда. */
  disabled?: boolean | undefined
  /** Каркас без значений (нет точек, загрузка): поля пустые и недоступны. */
  placeholder?: boolean | undefined
  /** Каркас загрузки: поля без маски «--:--», значения ещё неизвестны. */
  blank?: boolean | undefined
  /** Префикс ID сообщений ошибок: у каждой точки свои. */
  idPrefix: string
}>()
const emit = defineEmits<{ 'update:days': [days: DayDraft[]] }>()

const labelOf = (weekday: number) => WEEKDAYS.find((day) => day.weekday === weekday)?.label ?? ''
const errorId = (weekday: number) => `${props.idPrefix}-day-error-${weekday}`

function change(weekday: number, patch: Partial<DayDraft>): void {
  if (props.disabled || props.placeholder) return
  emit(
    'update:days',
    props.days.map((day) => (day.weekday === weekday ? { ...day, ...patch } : { ...day })),
  )
}

function toggle(day: DayDraft, open: boolean): void {
  // Включённый день без времени получает часы стартовой недели мастера.
  change(
    day.weekday,
    open && !day.opensAt && !day.closesAt
      ? { closed: false, opensAt: '10:00', closesAt: '19:00' }
      : { closed: !open },
  )
}

/** Образец копирования — первый рабочий день выбранной точки; нужен корректный интервал. */
const sample = computed(() => props.days.find((day) => !day.closed) ?? null)
const canApplyToAll = computed(() => {
  const first = sample.value
  return first !== null && weekIssues([first])?.[first.weekday] === undefined
})

function applyToAll(): void {
  const first = sample.value
  if (props.disabled || props.placeholder || !first || !canApplyToAll.value) return
  emit(
    'update:days',
    props.days.map((day) =>
      day.closed ? { ...day } : { ...day, opensAt: first.opensAt, closesAt: first.closesAt },
    ),
  )
}
</script>

<template>
  <div class="v2-week flex flex-col">
    <button
      type="button"
      class="week-apply max-md:hidden flex min-h-11 items-center self-start text-left text-sm font-semibold text-link disabled:cursor-not-allowed disabled:opacity-45"
      :class="placeholder || !canApplyToAll ? 'opacity-45' : ''"
      :disabled="disabled || placeholder || !canApplyToAll"
      @click="applyToAll"
    >
      Скопировать часы первого рабочего дня
    </button>
    <div class="week-columns border-b border-line pb-2 text-base text-secondary" aria-hidden="true">
      <span>День недели</span><span class="text-center">Открытие</span
      ><span class="text-center">Закрытие</span>
    </div>
    <ul
      :class="['week-days flex flex-col', placeholder ? 'opacity-[0.38]' : '']"
      aria-label="Дни недели"
    >
      <li v-for="day in days" :key="day.weekday" :data-weekday="day.weekday" class="week-day py-1">
        <div class="week-row">
          <label class="day-label flex min-h-11 min-w-0 items-center gap-1.5 text-base text-ink">
            <span class="relative flex size-6 shrink-0 items-center">
              <input
                type="checkbox"
                :name="`day-${day.weekday}`"
                class="peer size-6 appearance-none rounded-[6px] border border-line bg-paper checked:border-brand checked:bg-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                :checked="!day.closed"
                :disabled="disabled || placeholder"
                @change="toggle(day, ($event.target as HTMLInputElement).checked)"
              />
              <UiIcon
                name="check"
                class="pointer-events-none absolute left-0 hidden size-6 p-0.5 text-white peer-checked:block"
              /> </span
            >{{ labelOf(day.weekday) }}
          </label>
          <template v-if="!day.closed">
            <label class="min-w-0"
              ><span class="sr-only">{{ labelOf(day.weekday) }}, начало</span
              ><input
                :value="placeholder ? '' : day.opensAt"
                type="text"
                size="5"
                inputmode="numeric"
                autocomplete="off"
                :placeholder="blank ? '' : placeholder ? '--:--' : 'ЧЧ:ММ'"
                :name="`opens-${day.weekday}`"
                class="week-time"
                :aria-invalid="errors[day.weekday] ? true : undefined"
                :aria-describedby="errors[day.weekday] ? errorId(day.weekday) : undefined"
                :disabled="disabled || placeholder"
                @input="change(day.weekday, { opensAt: readTimeInput($event) })"
            /></label>
            <label class="min-w-0"
              ><span class="sr-only">{{ labelOf(day.weekday) }}, окончание</span
              ><input
                :value="placeholder ? '' : day.closesAt"
                type="text"
                size="5"
                inputmode="numeric"
                autocomplete="off"
                :placeholder="blank ? '' : placeholder ? '--:--' : 'ЧЧ:ММ'"
                :name="`closes-${day.weekday}`"
                class="week-time"
                :aria-invalid="errors[day.weekday] ? true : undefined"
                :aria-describedby="errors[day.weekday] ? errorId(day.weekday) : undefined"
                :disabled="disabled || placeholder"
                @input="change(day.weekday, { closesAt: readTimeInput($event) })"
            /></label>
          </template>
          <span v-else class="closed-day text-center text-base text-secondary">Выходной</span>
        </div>
        <p
          v-if="errors[day.weekday]"
          :id="errorId(day.weekday)"
          class="mt-1 text-sm leading-5 font-medium text-danger-ink"
        >
          {{ errors[day.weekday] }}
        </p>
      </li>
    </ul>
    <button
      type="button"
      class="week-apply md:hidden flex min-h-11 items-center self-start text-left text-sm font-semibold text-link disabled:cursor-not-allowed disabled:opacity-45"
      :class="placeholder || !canApplyToAll ? 'opacity-45' : ''"
      :disabled="disabled || placeholder || !canApplyToAll"
      @click="applyToAll"
    >
      Применить ко всем рабочим дням
    </button>
  </div>
</template>

<style scoped>
.week-day {
  padding-block: 1px;
}
.week-days {
  gap: 2px;
  margin-top: 5px;
}
.week-columns {
  padding-bottom: 4px;
}
.week-columns,
.week-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 80px 80px;
  column-gap: 8px;
  align-items: center;
}
.week-time {
  width: 100%;
  min-width: 0;
  height: 32px;
  border: 1px solid #748298;
  border-radius: 12px;
  background: var(--color-paper);
  padding: 4px 8px;
  text-align: center;
  font-size: 16px;
  line-height: 22px;
  color: var(--color-ink);
}
.week-time[aria-invalid='true'] {
  border-color: var(--color-danger-ink);
}
.week-time:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
}
.week-time:disabled {
  opacity: 1;
  cursor: not-allowed;
}
.closed-day {
  grid-column: 2 / -1;
}
.week-apply {
  order: 1;
  margin-top: 8px;
}
@media (min-width: 768px) {
  .week-day {
    padding-block: 3px;
  }
  .week-day:not(:last-child) {
    border-bottom: 1px solid var(--color-line);
  }
  .week-days {
    margin-top: 0;
    gap: 0;
  }
  .week-columns {
    padding-bottom: 8px;
  }
  .week-columns,
  .week-row {
    grid-template-columns: minmax(0, 1fr) 96px 96px;
    column-gap: 12px;
  }
  .week-apply {
    order: 0;
    margin-top: 0;
    margin-bottom: 8px;
  }
  .day-label {
    min-height: 36px;
  }
}
@media (max-width: 359px) {
  .week-columns,
  .week-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .week-columns > span:first-child,
  .day-label {
    grid-column: 1 / -1;
  }
  .closed-day {
    grid-column: 1 / -1;
  }
}
</style>
