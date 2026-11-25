import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { onboardingDefaultWeek } from '@/entities/location'
import V2ScheduleFields from '@/pages/onboarding/ui/V2ScheduleFields.vue'

const props = () => ({ days: onboardingDefaultWeek(), errors: {}, idPrefix: 'point-one' })
const changed = (wrapper: ReturnType<typeof mount>) =>
  wrapper.emitted('update:days')!.at(-1)![0] as ReturnType<typeof onboardingDefaultWeek>

describe('локальный редактор недели V2', () => {
  it('содержит 7 inline дней и 3 заголовка колонок, closed день без скрытых timeinputs', () => {
    const wrapper = mount(V2ScheduleFields, { props: props() })
    expect(wrapper.findAll('li[data-weekday]')).toHaveLength(7)
    expect(wrapper.get('.week-columns').text()).toBe('День неделиОткрытиеЗакрытие')
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(7)
    expect(wrapper.find('input[name="opens-7"]').exists()).toBe(false)
    expect(wrapper.get('li[data-weekday="7"]').text()).toContain('Выходной')
  })
  it('форматирует1234→12:34 и эмитит новый draft без изменения исходной недели', async () => {
    const initial = props()
    const wrapper = mount(V2ScheduleFields, { props: initial })
    await wrapper.get('input[name="opens-2"]').setValue('1234')
    expect(changed(wrapper)[1]!.opensAt).toBe('12:34')
    expect(initial.days[1]!.opensAt).toBe('10:00')
    expect(changed(wrapper)[0]).toEqual(initial.days[0])
    expect(changed(wrapper)[0]).not.toBe(initial.days[0])
  })
  it('ошибки связаны с обоими полями дня и ID выбранной точки', () => {
    const wrapper = mount(V2ScheduleFields, {
      props: { ...props(), errors: { 1: 'Исправьте время' } },
    })
    for (const field of ['opens-1', 'closes-1']) {
      expect(wrapper.get(`input[name="${field}"]`).attributes('aria-invalid')).toBe('true')
      expect(wrapper.get(`input[name="${field}"]`).attributes('aria-describedby')).toBe(
        'point-one-day-error-1',
      )
    }
    expect(wrapper.get('#point-one-day-error-1').text()).toBe('Исправьте время')
  })
  it('включение пустого выходного сохраняет прежний стартовый template10–19', async () => {
    const wrapper = mount(V2ScheduleFields, { props: props() })
    await wrapper.get('input[name="day-7"]').setValue(true)
    expect(changed(wrapper)[6]).toEqual({
      weekday: 7,
      closed: false,
      opensAt: '10:00',
      closesAt: '19:00',
    })
  })
  it('копирует первый корректный рабочий интервал только рабочим дням', async () => {
    const initial = props()
    initial.days[0] = { ...initial.days[0]!, opensAt: '08:15', closesAt: '17:45' }
    const wrapper = mount(V2ScheduleFields, { props: initial })
    await wrapper.get('button').trigger('click')
    expect(
      changed(wrapper)
        .slice(0, 6)
        .every((day) => day.opensAt === '08:15' && day.closesAt === '17:45'),
    ).toBe(true)
    expect(changed(wrapper)[6]).toEqual(initial.days[6])
  })
  it('некорректный образец не копируется; disabled/placeholder не эмитят правки', async () => {
    const initial = props()
    initial.days[0] = { ...initial.days[0]!, opensAt: '20:00', closesAt: '09:00' }
    const wrapper = mount(V2ScheduleFields, { props: initial })
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('update:days')).toBeUndefined()
    await wrapper.setProps({ disabled: true })
    await wrapper.get('input[name="opens-2"]').trigger('input')
    expect(wrapper.emitted('update:days')).toBeUndefined()
    await wrapper.setProps({ disabled: false, placeholder: true, blank: true })
    expect(wrapper.get('input[name="opens-2"]').element).toHaveProperty('value', '')
    expect(wrapper.get('input[name="opens-2"]').attributes('placeholder')).toBe('')
    expect(wrapper.get('input[name="opens-2"]').attributes('disabled')).toBeDefined()
  })
})
