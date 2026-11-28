import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { OnboardingStatus } from '@/entities/organization'
import { OnboardingProgress } from '@/widgets/onboarding-progress'

function status(done: string[]): OnboardingStatus {
  return {
    complete: false,
    nextStep: 'CHANNEL',
    steps: ['ORGANIZATION', 'TARIFF', 'LOCATION', 'SERVICES', 'CHANNEL', 'TELEGRAM_LINK'].map(
      (key) => ({ key, required: key !== 'TELEGRAM_LINK', done: done.includes(key) }),
    ),
    facts: {},
    computedAt: '2026-11-23T00:00:00Z',
  } as OnboardingStatus
}
const circles = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll('li').map((item) => {
    const circle = item.get('span[aria-hidden="true"]')
    return { text: circle.text(), icon: circle.find('svg').exists() }
  })
describe('пять шагов начала работы V2', () => {
  it('показывает тариф отдельным вторым шагом; личные уведомления не входят в маршрут', () => {
    const wrapper = mount(OnboardingProgress, {
      props: {
        status: status(['ORGANIZATION', 'TARIFF', 'LOCATION', 'SERVICES']),
        current: 'CHANNEL',
      },
    })
    expect(circles(wrapper)).toEqual([
      { text: '', icon: true },
      { text: '', icon: true },
      { text: '', icon: true },
      { text: '', icon: true },
      { text: '5', icon: false },
    ])
    expect(wrapper.text()).not.toContain('Уведомления в Telegram')
    expect(wrapper.get('p').text()).toBe('Шаг 5 из 5')
    expect(wrapper.get('li[aria-current="step"]').get('.sr-only').text()).toContain(
      'Источник сообщений текущий шаг',
    )
    wrapper.unmount()
  })
  it('без статуса не выдумывает завершённые шаги', () => {
    const wrapper = mount(OnboardingProgress, { props: { status: null, current: 'LOCATION' } })
    expect(circles(wrapper).map((circle) => circle.text)).toEqual(['1', '2', '3', '4', '5'])
    expect(wrapper.get('p').text()).toBe('Шаг 3 из 5')
    wrapper.unmount()
  })
  it('галочка источника не зависит от необязательной привязки личных уведомлений', () => {
    const wrapper = mount(OnboardingProgress, {
      props: { status: status(['CHANNEL']), current: 'SERVICES' },
    })
    expect(circles(wrapper)[4]).toEqual({ text: '', icon: true })
    wrapper.unmount()
  })
  it('все шаги раскрываются, завершённый шаг можно выбрать, будущий недоступен', async () => {
    const wrapper = mount(OnboardingProgress, {
      props: { status: status(['ORGANIZATION']), current: 'TARIFF' },
    })
    const toggle = wrapper.get('[aria-controls="onboarding-all-steps"]')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.findAll('li button')[2]!.attributes('disabled')).toBeDefined()
    await wrapper.findAll('li button')[0]!.trigger('click')
    expect(wrapper.emitted('select')).toEqual([['ORGANIZATION']])
    expect(toggle.attributes('aria-expanded')).toBe('false')
    wrapper.unmount()
  })
  it('использует разрешённые сервером шаги независимо от галочек', async () => {
    const wrapper = mount(OnboardingProgress, {
      props: {
        status: status(['ORGANIZATION', 'CHANNEL']),
        current: 'LOCATION',
        available: ['ORGANIZATION', 'LOCATION', 'SERVICES'],
      },
    })
    const buttons = wrapper.findAll('li button')
    expect(buttons[4]!.attributes('disabled')).toBeDefined()
    expect(circles(wrapper)[4]?.icon).toBe(true)
    await buttons[3]!.trigger('click')
    expect(wrapper.emitted('select')).toEqual([['SERVICES']])
    wrapper.unmount()
  })
})
