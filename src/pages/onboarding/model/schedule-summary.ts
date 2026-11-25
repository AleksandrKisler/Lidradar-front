/** Сводка текущего черновика: соседние дни объединяются только при одинаковых часах. */
import { WEEKDAYS, type DayDraft } from '@/entities/location'

export interface ScheduleSummaryRow {
  days: string
  hours: string
}
export function scheduleSummary(days: readonly DayDraft[]): ScheduleSummaryRow[] {
  const groups: { first: number; last: number; hours: string }[] = []
  for (const weekday of WEEKDAYS) {
    const day = days.find((item) => item.weekday === weekday.weekday)
    const hours = !day
      ? 'Не задано'
      : day.closed
        ? 'Выходной'
        : day.opensAt && day.closesAt
          ? `${day.opensAt}–${day.closesAt}`
          : 'Время не указано'
    const previous = groups.at(-1)
    if (previous?.hours === hours) previous.last = weekday.weekday
    else groups.push({ first: weekday.weekday, last: weekday.weekday, hours })
  }
  const label = (value: number) => WEEKDAYS.find((day) => day.weekday === value)!.short
  return groups.map((group) => ({
    days:
      group.first === group.last
        ? label(group.first)
        : `${label(group.first)}–${label(group.last)}`,
    hours: group.hours,
  }))
}
