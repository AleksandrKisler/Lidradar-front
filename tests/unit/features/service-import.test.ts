// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { ServiceImportDialog } from '@/features/services/import-services'

const body = new DOMWrapper(document.body)
const wrappers: { unmount(): void }[] = []

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  document.body.innerHTML = ''
})

it('distinguishes checking, preview, and a saved result using the file from the open dialog', async () => {
  const wrapper = mount(ServiceImportDialog, {
    props: { contextKey: 'test-owner-company', companyName: 'Detail Lab', open: true },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  await flushPromises()
  const file = new File(['test content'], 'Исходное имя.xlsx')
  const input = body.get('input[type=file]')
  Object.defineProperty(input.element, 'files', { value: [file] })
  await input.trigger('change')
  expect(wrapper.emitted('fileSelected')).toEqual([[file]])

  const name = file.name
  const text = () => body.get('[role=dialog]').text()
  await wrapper.setProps({ presentation: { kind: 'checking' } })
  expect(text()).toContain('Проверяем прайс')
  expect(text()).toContain(name)
  expect(text()).not.toContain('Подтвердить импорт')

  const summary = { source: 'Лист «Прайс»', counts: [], rows: [] }
  await wrapper.setProps({ presentation: { kind: 'preview', ...summary } })
  expect(text()).toContain('Проверьте изменения')
  expect(text()).toContain(name)
  expect(text()).toContain(summary.source)
  expect(body.get('[role=dialog]').get('button[disabled]').text()).toBe('Подтвердить импорт')
  expect(wrapper.emitted('confirm')).toBeUndefined()

  await wrapper.setProps({ presentation: { kind: 'result', ...summary } })
  expect(text()).toContain('Изменения сохранены в каталоге услуг.')
  expect(text()).toContain(name)
  expect(text()).not.toContain('Проверьте изменения')
  await wrapper.setProps({ open: false })
  await flushPromises()
  await wrapper.setProps({ open: true })
  await flushPromises()
  expect(text()).toContain(summary.source)
  expect(text()).not.toContain(name)
})

it('requires every selection and a separate final confirmation before emitting a write intent', async () => {
  const wrapper = mount(ServiceImportDialog, {
    props: {
      contextKey: 'owner-company',
      open: true,
      presentation: {
        kind: 'selection',
        title: 'Уточните параметры CSV',
        source: 'CSV',
        description: 'Выберите оба параметра.',
        fields: [
          { name: 'encoding', label: 'Кодировка', options: [{ value: 'utf8', label: 'UTF-8' }] },
          { name: 'delimiter', label: 'Разделитель', options: [{ value: ';', label: ';' }] },
        ],
      },
    },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  await flushPromises()
  const dialog = () => body.get('[role=dialog]')
  const button = (text: string) =>
    dialog()
      .findAll('button')
      .find((item) => item.text() === text)!
  const check = () => button('Проверить прайс')
  expect(check().attributes('disabled')).toBeDefined()
  await dialog().get('input[name=encoding]').trigger('change')
  expect(check().attributes('disabled')).toBeDefined()
  await dialog().get('input[name=delimiter]').trigger('change')
  await check().trigger('click')
  expect(wrapper.emitted('select')).toEqual([[{ encoding: 'utf8', delimiter: ';' }]])

  await wrapper.setProps({
    presentation: {
      kind: 'preview',
      source: 'CSV',
      counts: [{ value: 1, label: 'Добавим' }],
      rows: [],
      canConfirm: true,
    },
  })
  await button('Подтвердить импорт').trigger('click')
  expect(dialog().text()).toContain('Изменения применятся после подтверждения.')
  expect(wrapper.emitted('confirm')).toBeUndefined()
  await button('К предпросмотру').trigger('click')
  expect(dialog().text()).toContain('Проверьте изменения')
  await button('Подтвердить импорт').trigger('click')
  await button('Подтвердить импорт').trigger('click')
  expect(wrapper.emitted('confirm')).toEqual([[]])
})

it('lets the user close an already submitted operation while retaining the filename only in the dialog', async () => {
  const wrapper = mount(ServiceImportDialog, {
    props: {
      contextKey: 'owner-company',
      open: true,
      'onUpdate:open': (open) => void wrapper.setProps({ open }),
    },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  await flushPromises()
  const file = new File(['content'], 'Прайс.csv')
  const input = body.get('input[type=file]')
  Object.defineProperty(input.element, 'files', { value: [file] })
  await input.trigger('change')

  await wrapper.setProps({ presentation: { kind: 'sending' } })
  const dialog = () => body.get('[role=dialog]')
  expect(dialog().text()).toContain('Импортируем прайс')
  expect(dialog().text()).toContain('Прайс.csv')
  await dialog().get('button[aria-label="Закрыть импорт"]').trigger('click')
  await flushPromises()
  expect(wrapper.emitted('close')).toEqual([[]])
  expect(body.find('[role=dialog]').exists()).toBe(false)

  await wrapper.setProps({ presentation: { kind: 'recovering' }, open: true })
  await flushPromises()
  expect(dialog().text()).toContain('Проверяем результат импорта')
  expect(dialog().text()).not.toContain('Прайс.csv')
})
