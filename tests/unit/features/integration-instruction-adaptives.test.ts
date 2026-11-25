import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import TelegramInstructionDialog from '@/features/connect-channel/ui/TelegramInstructionDialog.vue'
import { GUIDE_JUMPS } from '@/features/connect-channel/model/guide-steps'
import {
  MOBILE_GUIDE_STEPS,
  TABLET_GUIDE_STEPS,
} from '@/features/connect-channel/model/mobile-guide-steps'

const body = () => new DOMWrapper(document.body)
const list = () => body().get('ol')
const originalWidth = window.innerWidth
const mounted: VueWrapper[] = []
function resize(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
  window.dispatchEvent(new Event('resize'))
}
async function open(width: number, adaptive?: boolean) {
  resize(width)
  const wrapper = mount(TelegramInstructionDialog, {
    props: { open: true, ...(adaptive === undefined ? {} : { adaptive }) },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  await flushPromises()
  await vi.waitFor(() => expect(document.querySelector('ol')).not.toBeNull())
  if (adaptive && width < 1024) {
    await vi.waitFor(() => expect(body().find('[data-guide-illustration]').exists()).toBe(true))
  }
  return wrapper
}
const buttonByText = (text: string) =>
  body()
    .findAll('button')
    .find((button) => button.text() === text)!

describe('инструкция интеграций: opt-in approved adaptives', () => {
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    document.body.innerHTML = ''
    resize(originalWidth)
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each([undefined, false])(
    'default adaptive=%s сохраняет macOS на mobile и все 16 шагов',
    async (adaptive) => {
      await open(390, adaptive)
      expect(list().attributes('data-guide-platform')).toBe('macOS')
      expect(list().findAll(':scope > li')).toHaveLength(16)
      expect(body().text()).toContain('16 шагов в Telegram для macOS')
      expect(list().get('#guide-step-1').text()).toContain('Dock macOS')
      expect(list().get('#guide-step-15').text()).toContain('Нажмите «Готово»')
      expect(list().get('#guide-step-1').findAll('img')).toHaveLength(2)
      expect(list().get('#guide-step-1 img').attributes('src')).toContain('/guide/step-01.png')
      expect(body().find('[data-guide-illustration]').exists()).toBe(false)
      expect(body().find('.guide-nav--adaptive').exists()).toBe(false)
    },
  )

  it('iPhone показывает точные 16 действий, только активные phone images и native форму завершения', async () => {
    await open(390, true)
    expect(MOBILE_GUIDE_STEPS).toHaveLength(16)
    expect(list().attributes('data-guide-platform')).toBe('iPhone')
    expect(list().attributes('data-guide-layout')).toBe('mobile')
    expect(body().text()).toContain('16 шагов · Telegram на iPhone')
    expect(list().findAll(':scope > li')).toHaveLength(16)
    for (let index = 0; index < 15; index++) {
      const step = list().get(`#guide-step-${index + 1}`)
      const image = step.get('img')
      expect(image.attributes('src')).toContain(
        `/guide-mobile/step-${String(index + 1).padStart(2, '0')}.png`,
      )
      expect(image.attributes('loading')).toBe('lazy')
      expect(step.get('button').attributes('aria-label')).toBe(
        `Увеличить скриншот шага ${index + 1}`,
      )
    }
    expect(list().get('#guide-step-3').text()).toContain('Нажмите Open')
    expect(list().get('#guide-step-15').text()).toContain(
      'Отдельной кнопки «Готово» на этом экране нет',
    )
    const last = list().get('#guide-step-16')
    expect(last.find('[data-guide-illustration="LidRadar"]').exists()).toBe(true)
    expect(last.text()).toContain('Название подключения')
    expect(last.text()).toContain('Токен бота')
    expect(last.find('input').exists()).toBe(false)
    expect(last.find('form').exists()).toBe(false)
    expect(list().find('img[src*="/guide/"]').exists()).toBe(false)
  })

  it('tablet использует iPad copy, четыре jump anchors и approved iPhone action15', async () => {
    await open(834, true)
    expect(TABLET_GUIDE_STEPS).toHaveLength(16)
    expect(list().attributes('data-guide-platform')).toBe('macOS')
    expect(list().attributes('data-guide-layout')).toBe('tablet')
    expect(body().text()).toContain('16 шагов · iPad. Временные кадры macOS; в шаге 15 — iPhone.')
    expect(list().get('#guide-step-1').text()).toContain('на главном экране iPad или в Dock')
    expect(list().get('#guide-step-1 img').attributes('src')).toContain('/guide/step-01.png')
    expect(list().get('#guide-step-15 img').attributes('src')).toContain(
      '/guide-mobile/step-15.png',
    )
    expect(list().get('#guide-step-15').text()).toContain(
      'На iPad настройки также отправляются стрелкой «Назад»',
    )
    expect(list().get('#guide-step-16').text()).toContain('планшетная форма LidRadar')
    expect(body().get('[role="dialog"]').attributes('style')).toContain('--sh: 1066px')
    const nav = body().get('nav[aria-label="Этапы инструкции"]')
    expect(nav.findAll('button')).toHaveLength(4)
    const scroll = vi.fn()
    for (const jump of GUIDE_JUMPS) {
      const target = list().get(`#guide-step-${jump.step}`).element
      Object.defineProperty(target, 'scrollIntoView', { configurable: true, value: scroll })
      const control = nav.findAll('button').find((button) => button.text().includes(jump.label))!
      await control.trigger('click')
      expect(scroll).toHaveBeenLastCalledWith({ block: 'start' })
    }
    expect(scroll).toHaveBeenCalledTimes(4)
  })

  it('zoom использует phone illustration и при закрытии возвращает фокус к своему шагу', async () => {
    await open(390, true)
    const source = list().get('#guide-step-3 button')
    ;(source.element as HTMLElement).focus()
    await source.trigger('click')
    await flushPromises()
    const zoom = body().findAll('[role="dialog"]').at(-1)!
    expect(zoom.text()).toContain('Шаг 3. Нажмите Open')
    const illustration = zoom.get('[data-guide-illustration="iPhone"] > img')
    expect(illustration.attributes('src')).toContain('/guide-mobile/step-03.png')
    expect(illustration.attributes('loading')).toBe('eager')
    await buttonByText('Закрыть').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(document.activeElement).toBe(source.element))
    expect(body().findAll('[role="dialog"]')).toHaveLength(1)
  })

  it('resize закрывает zoom и переключает платформу, desktop сохраняет прежний guide', async () => {
    await open(390, true)
    await list().get('#guide-step-15 button').trigger('click')
    await flushPromises()
    resize(834)
    await flushPromises()
    expect(body().findAll('[role="dialog"]')).toHaveLength(1)
    expect(list().attributes('data-guide-layout')).toBe('tablet')
    expect(list().get('#guide-step-15').text()).toContain('На iPad настройки')
    resize(1440)
    await flushPromises()
    expect(list().attributes('data-guide-layout')).toBe('desktop')
    expect(list().get('#guide-step-15').text()).toContain('Нажмите «Готово»')
    expect(body().find('[data-guide-illustration]').exists()).toBe(false)
    expect(list().get('#guide-step-1 img').attributes('src')).toContain('/guide/step-01.png')
  })

  it('«Вернуться к подключению» закрывает guide без собственной команды или reset формы', async () => {
    const wrapper = await open(320, true)
    await buttonByText('Вернуться к подключению').trigger('click')
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
    expect(wrapper.emitted()).not.toHaveProperty('submit')
  })
})

describe('local deferred TG focus recovery', () => {
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    document.body.innerHTML = ''
    resize(originalWidth)
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  async function closeZoomPending() {
    const wrapper = await open(390, true)
    const source = list().get('#guide-step-3 button')
    ;(source.element as HTMLElement).focus()
    await source.trigger('click')
    await flushPromises()
    const focus = vi.spyOn(source.element as HTMLElement, 'focus')
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    await buttonByText('Закрыть').trigger('click')
    await flushPromises()
    return { wrapper, source, focus }
  }
  it('restores the actual step in the cleanup macrotask, not in the unmount microtask', async () => {
    const { source, focus } = await closeZoomPending()
    expect(focus).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(focus).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(source.element)
  })
  it('waits for child visibility created only after ancestor completion', async () => {
    const { source, focus } = await closeZoomPending()
    const ancestor = source.element.parentElement!
    let finishParent!: () => void,
      finishChild!: () => void,
      childStarted = false
    const parentDone = new Promise<void>((resolve) => {
      finishParent = () => {
        childStarted = true
        resolve()
      }
    })
    const childDone = new Promise<void>((resolve) => {
      finishChild = resolve
    })
    const transition = (finished: Promise<void>) => ({
      transitionProperty: 'visibility',
      effect: { getComputedTiming: () => ({ endTime: 0.01 }) },
      finished,
    })
    Object.defineProperty(ancestor, 'getAnimations', {
      configurable: true,
      value: () => [transition(parentDone)],
    })
    Object.defineProperty(source.element, 'getAnimations', {
      configurable: true,
      value: () => (childStarted ? [transition(childDone)] : []),
    })
    await vi.runAllTimersAsync()
    expect(focus).not.toHaveBeenCalled()
    finishParent()
    await flushPromises()
    expect(childStarted).toBe(true)
    expect(focus).not.toHaveBeenCalled()
    finishChild()
    await flushPromises()
    expect(document.activeElement).toBe(source.element)
  })
  it('does not cancel recovery for a resize without a width/layout change', async () => {
    const { source } = await closeZoomPending()
    resize(390)
    await flushPromises()
    await vi.runAllTimersAsync()
    expect(document.activeElement).toBe(source.element)
  })
  it.each([false, true])(
    'waits for finite visibility completion and preserves late user focus=%s',
    async (newFocus) => {
      const { source, focus } = await closeZoomPending()
      let finish!: () => void
      const finished = new Promise<void>((resolve) => {
        finish = resolve
      })
      Object.defineProperty(source.element, 'getAnimations', {
        configurable: true,
        value: () => [
          {
            transitionProperty: 'visibility',
            effect: { getComputedTiming: () => ({ endTime: 0.01 }) },
            finished,
          },
          // Neither unrelated keyframes nor an infinite visibility effect may block recovery.
          {
            effect: { getComputedTiming: () => ({ endTime: Infinity }) },
            finished: new Promise(() => {}),
          },
          {
            transitionProperty: 'visibility',
            effect: { getComputedTiming: () => ({ endTime: Infinity }) },
            finished: new Promise(() => {}),
          },
        ],
      })
      await vi.runAllTimersAsync()
      expect(focus).not.toHaveBeenCalled()
      const other = body().get('nav button').element as HTMLButtonElement
      if (newFocus) other.focus()
      finish()
      await flushPromises()
      if (newFocus) {
        expect(focus).not.toHaveBeenCalled()
        expect(document.activeElement).toBe(other)
      } else expect(document.activeElement).toBe(source.element)
    },
  )
  it('does not refocus after unmount while a visibility transition is completing', async () => {
    const { wrapper, source, focus } = await closeZoomPending()
    let cancel!: (reason: unknown) => void
    const finished = new Promise<void>((_, reject) => {
      cancel = reject
    })
    Object.defineProperty(source.element, 'getAnimations', {
      configurable: true,
      value: () => [
        {
          transitionProperty: 'visibility',
          effect: { getComputedTiming: () => ({ endTime: 0.01 }) },
          finished,
        },
      ],
    })
    await vi.runAllTimersAsync()
    wrapper.unmount()
    cancel(new Error('transition canceled'))
    await flushPromises()
    expect(focus).not.toHaveBeenCalled()
  })
  it.each(['rotation', 'parent-close', 'reopen', 'replace-zoom', 'unmount'] as const)(
    'cancels a queued zoom return on %s',
    async (cause) => {
      const { wrapper, focus } = await closeZoomPending()
      if (cause === 'rotation') resize(834)
      if (cause === 'parent-close') await wrapper.setProps({ open: false })
      if (cause === 'reopen') {
        await wrapper.setProps({ open: false })
        await wrapper.setProps({ open: true })
      }
      if (cause === 'replace-zoom') await list().get('#guide-step-4 button').trigger('click')
      if (cause === 'unmount') wrapper.unmount()
      await flushPromises()
      await vi.runAllTimersAsync()
      expect(focus).not.toHaveBeenCalled()
    },
  )
  it('does not steal new user focus while the return is queued', async () => {
    const { focus } = await closeZoomPending()
    const other = document.createElement('button')
    document.body.append(other)
    other.focus()
    await vi.runAllTimersAsync()
    expect(focus).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(other)
  })
  it.each(['disabled', 'hidden', 'aria-hidden'] as const)(
    'does not refocus a now %s invoker',
    async (state) => {
      const { source, focus } = await closeZoomPending()
      if (state === 'disabled') (source.element as HTMLButtonElement).disabled = true
      else if (state === 'hidden') (source.element as HTMLElement).style.visibility = 'hidden'
      else source.element.setAttribute('aria-hidden', 'true')
      await vi.runAllTimersAsync()
      expect(focus).not.toHaveBeenCalled()
    },
  )
  it.each(['normal', 'new-focus', 'rotation', 'reopen'] as const)(
    'handles intentional v-if dismissal without stealing focus after %s',
    async (cause) => {
      const show = ref(true),
        caller = document.createElement('button')
      document.body.append(caller)
      caller.focus()
      const wrapper = mount(
        defineComponent(
          () => () =>
            show.value
              ? h(TelegramInstructionDialog, {
                  open: true,
                  'onUpdate:open': (value: boolean) => {
                    show.value = value
                  },
                  returnFocus: () => caller,
                })
              : null,
        ),
        { attachTo: document.body },
      )
      mounted.push(wrapper)
      await flushPromises()
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
      await buttonByText('Вернуться к подключению').trigger('click')
      await flushPromises()
      expect(wrapper.findComponent(TelegramInstructionDialog).exists()).toBe(false)
      const focus = vi.spyOn(caller, 'focus')
      if (cause === 'new-focus') {
        const other = document.createElement('button')
        document.body.append(other)
        other.focus()
      }
      if (cause === 'rotation') resize(834)
      if (cause === 'reopen') {
        show.value = true
        await flushPromises()
      }
      await vi.runAllTimersAsync()
      if (cause === 'normal') expect(document.activeElement).toBe(caller)
      else expect(focus).not.toHaveBeenCalled()
    },
  )
  it('external/context unmount never queues a return to the old caller', async () => {
    const caller = document.createElement('button')
    document.body.append(caller)
    caller.focus()
    const wrapper = mount(TelegramInstructionDialog, {
      props: { open: true, returnFocus: () => caller },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await flushPromises()
    const focus = vi.spyOn(caller, 'focus')
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    wrapper.unmount()
    await flushPromises()
    await vi.runAllTimersAsync()
    expect(focus).not.toHaveBeenCalled()
  })
  it.each(['same', 'different'] as const)(
    'resolves a replaced callback to the %s actual DOM target',
    async (kind) => {
      const caller = document.createElement('button'),
        other = document.createElement('button')
      document.body.append(caller, other)
      const wrapper = mount(TelegramInstructionDialog, {
        props: { open: true, returnFocus: () => caller },
        attachTo: document.body,
      })
      mounted.push(wrapper)
      await vi.dynamicImportSettled()
      await flushPromises()
      await vi.waitFor(() => expect(buttonByText('Вернуться к подключению')).toBeDefined())
      const focus = vi.spyOn(caller, 'focus')
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
      await buttonByText('Вернуться к подключению').trigger('click')
      await wrapper.setProps({ returnFocus: () => (kind === 'same' ? caller : other) })
      await flushPromises()
      await vi.runAllTimersAsync()
      if (kind === 'same') expect(document.activeElement).toBe(caller)
      else expect(focus).not.toHaveBeenCalled()
    },
  )
})
