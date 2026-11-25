import { describe, expect, it } from 'vitest'
import { onboardingDefaultWeek } from '@/entities/location'
import { scheduleSummary } from '@/pages/onboarding/model/schedule-summary'

describe('V2: сводка фактического черновика недели', () => {
  it('объединяет одинаковые соседние дни и сохраняет выходной', () => {
    expect(scheduleSummary(onboardingDefaultWeek())).toEqual([
      { days: 'Пн–Сб', hours: '10:00–19:00' },
      { days: 'Вс', hours: 'Выходной' },
    ])
  })
  it('показывает разные часы каждого отрезка, не заменяет стандартным графиком', () => {
    const days = onboardingDefaultWeek()
    days[1] = { ...days[1]!, opensAt: '08:15', closesAt: '12:45' }
    expect(scheduleSummary(days)).toEqual([
      { days: 'Пн', hours: '10:00–19:00' },
      { days: 'Вт', hours: '08:15–12:45' },
      { days: 'Ср–Сб', hours: '10:00–19:00' },
      { days: 'Вс', hours: 'Выходной' },
    ])
  })
  it('различает выходной, неполное время и отсутствующий день', () => {
    const days = onboardingDefaultWeek().filter((day) => day.weekday !== 1)
    days[0] = { ...days[0]!, opensAt: '' }
    expect(scheduleSummary(days).slice(0, 2)).toEqual([
      { days: 'Пн', hours: 'Не задано' },
      { days: 'Вт', hours: 'Время не указано' },
    ])
  })
  it('все выходные объединяются без потери дней', () => {
    expect(
      scheduleSummary(onboardingDefaultWeek().map((day) => ({ ...day, closed: true }))),
    ).toEqual([{ days: 'Пн–Вс', hours: 'Выходной' }])
  })
})
