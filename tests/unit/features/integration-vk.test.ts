import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import VKConnectionDialog from '@/features/connect-channel/ui/VKConnectionDialog.vue'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useSessionStore } from '@/entities/session'
import {
  connectChannel,
  integrationKeys,
  repairVKConnection,
  type ChannelConnection,
} from '@/entities/integration'
import { saveIntegrationDraft, takeIntegrationDraft, useRepairVK } from '@/features/connect-channel'
vi.mock('@/entities/integration', async (original) => ({
  ...(await original<typeof import('@/entities/integration')>()),
  repairVKConnection: vi.fn(),
  connectChannel: vi.fn(),
}))
let session: ReturnType<typeof useSessionStore>,
  client: QueryClient,
  wrapper: VueWrapper | undefined
const base: ChannelConnection = {
  id: 'vk-a',
  name: 'Запись Центра',
  provider: 'VK_COMMUNITY',
  locationId: 'location-a',
  status: 'ERROR',
  capabilities: ['CAN_RECEIVE_MESSAGES'],
  lastEventAt: null,
  lastSuccessAt: null,
  lastErrorAt: null,
  lastErrorCode: 'VK_LONG_POLL_DISABLED',
  createdAt: '',
  updatedAt: '',
  vk: {
    generation: 4,
    communityId: '123',
    communityName: 'Пример',
    phase: 'ACTION_REQUIRED',
    nextAction: 'CHECK_VK_SETTINGS',
    startedAt: '',
    settingsCheckedAt: null,
    incomingAt: null,
    outgoingAt: null,
    coverageGaps: [],
  },
}
beforeEach(() => {
  vi.resetAllMocks()
  setActivePinia(createPinia())
  session = useSessionStore()
  session.$patch({
    status: 'authenticated',
    tenantId: 'tenant-a',
    user: {
      id: 'user-a',
      email: 'owner@example.test',
      displayName: 'Owner',
      status: 'ACTIVE',
      emailVerifiedAt: null,
      deletionDueAt: null,
      createdAt: '',
      updatedAt: '',
    },
    memberships: [
      { tenantId: 'tenant-a', organizationName: 'A', role: 'OWNER' },
      { tenantId: 'tenant-b', organizationName: 'B', role: 'OWNER' },
    ],
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  client.clear()
  document.body.innerHTML = ''
})
describe('Интеграции: собственный черновик и VK repair', () => {
  it('copies only name/location, consumes once, and never writes storage', () => {
    const draft = { name: 'Запись Центра', locationId: 'location-a', token: 'synthetic-secret' }
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    saveIntegrationDraft(session, 'tenant-a', draft)
    expect(takeIntegrationDraft(session, 'tenant-a')).toEqual({
      name: draft.name,
      locationId: draft.locationId,
    })
    expect(takeIntegrationDraft(session, 'tenant-a')).toBeNull()
    expect(storage).not.toHaveBeenCalled()
    storage.mockRestore()
  })
  it.each(['tenant', 'user', 'role', 'logout'] as const)(
    'destroys the draft after %s changes, including a switch back',
    (change) => {
      saveIntegrationDraft(session, 'tenant-a', { name: 'A', locationId: 'L' })
      if (change === 'tenant') {
        session.tenantId = 'tenant-b'
        session.tenantId = 'tenant-a'
      }
      if (change === 'user') {
        session.user = { ...session.user!, id: 'user-b' }
      }
      if (change === 'logout') session.status = 'guest'
      if (change === 'role') {
        session.memberships[0]!.role = 'MANAGER'
      }
      expect(takeIntegrationDraft(session, 'tenant-a')).toBeNull()
    },
  )
  it('repairs the same ID/generation once and rereads source/usage after an unknown response', async () => {
    let reject!: (cause: unknown) => void
    vi.mocked(repairVKConnection).mockImplementationOnce(
      () =>
        new Promise((_, no) => {
          reject = no
        }),
    )
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    let repair!: ReturnType<typeof useRepairVK>
    const connection = ref(base)
    wrapper = mount(
      defineComponent({
        setup() {
          repair = useRepairVK(
            () => session.tenantId!,
            () => connection.value,
          )
          return () => h('div')
        },
      }),
      { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } },
    )
    const first = repair.run()
    await repair.run()
    expect(repairVKConnection).toHaveBeenCalledTimes(1)
    const command = vi.mocked(repairVKConnection).mock.calls[0]!
    expect(command[0]).toBe('tenant-a')
    expect(command[1]).toBe('vk-a')
    expect(command[2]).toMatchObject({ expectedGeneration: 4 })
    expect(command[2]).not.toHaveProperty('vk')
    reject(new TypeError('network'))
    await first
    expect(repair.error.value).toContain('неизвестен')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: integrationKeys.list('tenant-a') })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['tenant', 'tenant-a', 'tariff'] })
    vi.mocked(repairVKConnection).mockResolvedValueOnce(base)
    await repair.run()
    expect(vi.mocked(repairVKConnection).mock.calls[1]![2]).toEqual(command[2])
    session.memberships[0]!.role = 'MANAGER'
    await repair.run()
    expect(repairVKConnection).toHaveBeenCalledTimes(2)
  })
})

async function mountNameDialog() {
  const open = ref(false)
  const host = defineComponent(
    () => () =>
      h(VKConnectionDialog, {
        open: open.value,
        'onUpdate:open': (value: boolean) => {
          open.value = value
        },
        tenantId: 'tenant-a',
        locations: [
          {
            id: 'location-a',
            name: 'Центр',
            active: true,
            timezone: 'Europe/Moscow',
            responseThresholdMinutes: 15,
            agreementThresholdMinutes: 120,
            businessHours: [],
            createdAt: '2026-10-25T11:30:00Z',
            updatedAt: '2026-10-25T11:30:00Z',
          },
        ],
        summary: 'Growth · Занято 1 из 4',
        tariffName: 'Growth',
        full: false,
      }),
  )
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/integrations', component: host }],
  })
  await router.push('/integrations')
  await router.isReady()
  wrapper = mount(
    defineComponent(() => () => h(RouterView)),
    {
      global: { plugins: [router, [VueQueryPlugin, { queryClient: client }]] },
      attachTo: document.body,
    },
  )
  await flushPromises()
  open.value = true
  await flushPromises()
  return new DOMWrapper(document.body).get('[role="dialog"]')
}

describe('VK name clear preserves command intent', () => {
  it('clears only the draft name, restores input focus and keeps maxlength/error semantics without POST', async () => {
    const dialog = await mountNameDialog()
    const input = dialog.get('input[type="text"]')
    expect(input.attributes('maxlength')).toBe('200')
    expect(dialog.find('[aria-label="Очистить название подключения"]').exists()).toBe(false)
    await input.setValue('Я'.repeat(200))
    await dialog.get('[aria-label="Очистить название подключения"]').trigger('click')
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(document.activeElement).toBe(input.element)
    expect(dialog.find('[aria-label="Очистить название подключения"]').exists()).toBe(false)
    expect(connectChannel).not.toHaveBeenCalled()
    await dialog.get('form').trigger('submit')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(dialog.text()).toContain('Укажите название подключения')
    expect(connectChannel).not.toHaveBeenCalled()
  })

  it('rejects clear during a pending command and an unknown retained intent; retry keeps its request id', async () => {
    let reject!: (cause: unknown) => void
    vi.mocked(connectChannel).mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail
        }),
    )
    const dialog = await mountNameDialog()
    const input = dialog.get('input[type="text"]')
    await input.setValue('Исходный черновик')
    await dialog.get('input[name="vkToken"]').setValue('synthetic-write-only')
    await dialog.get('form').trigger('submit')
    expect(connectChannel).toHaveBeenCalledTimes(1)
    const command = vi.mocked(connectChannel).mock.calls[0]![2]
    const clear = dialog.get('[aria-label="Очистить название подключения"]')
    expect(clear.attributes('disabled')).toBeDefined()
    clear.element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('Исходный черновик')
    reject(new TypeError('synthetic network'))
    await flushPromises()
    expect(dialog.text()).toContain('Результат запроса неизвестен')
    expect(clear.attributes('disabled')).toBeDefined()
    clear.element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('Исходный черновик')
    expect(connectChannel).toHaveBeenCalledTimes(1)
    vi.mocked(connectChannel).mockRejectedValueOnce(new TypeError('synthetic retry network'))
    await dialog.get('input[name="vkToken"]').setValue('synthetic-retry')
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(connectChannel).toHaveBeenCalledTimes(2)
    expect(vi.mocked(connectChannel).mock.calls[1]![2].clientRequestId).toBe(
      command.clientRequestId,
    )
  })
})
