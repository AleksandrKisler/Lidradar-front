import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'
import { ApiError } from '@/shared/api'
import { fetchMe, useSessionStore } from '@/entities/session'
import {
  ownRiskFeedbackKey,
  recordRiskFeedback,
  type OwnRiskFeedback,
  type RiskFeedback,
} from '@/entities/risk'
import { RiskFeedbackPanel } from '@/features/risk-feedback'

vi.mock('@/entities/session/api/auth-api', () => ({
  fetchMe: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
}))
vi.mock('@/entities/risk/api/commands', () => ({
  acknowledgeRisk: vi.fn(),
  resolveRisk: vi.fn(),
  ensureRecommendation: vi.fn(),
  createAction: vi.fn(),
  createOutcome: vi.fn(),
  recordRiskFeedback: vi.fn(),
}))

function feedbackOf(overrides: Partial<RiskFeedback> = {}): RiskFeedback {
  return {
    id: 'fb-1',
    riskId: 'risk-1',
    opportunityId: 'opp-1',
    actorId: 'user-1',
    verdict: 'TRUE_POSITIVE',
    note: '',
    context: {
      type: 'NO_RESPONSE',
      severity: 'HIGH',
      status: 'OPEN',
      source: 'MANUAL',
      policyVersion: 'v1',
      triggerMessageId: 'msg-1',
      opportunityStage: 'NEW',
      detectedAt: '2026-09-18T10:00:00Z',
    },
    datasetEligible: true,
    createdAt: '2026-09-18T12:00:00Z',
    ...overrides,
  }
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30))
  await flushPromises()
}

const body = () => new DOMWrapper(document.body)

function assessmentResponse(feedback: OwnRiskFeedback | null, status = 200) {
  const payload =
    status === 200
      ? { feedback }
      : {
          error: {
            code: status === 403 ? 'FORBIDDEN' : status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL',
          },
        }
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('RiskFeedbackPanel', () => {
  let queryClient: QueryClient
  let saved: OwnRiskFeedback | null
  const read = vi.fn<(request: Request) => Promise<Response>>()
  function recordSuccessfulWrite(result: RiskFeedback) {
    vi.mocked(recordRiskFeedback).mockImplementationOnce(async () => {
      saved = {
        verdict: result.verdict,
        reason: result.reason ?? null,
        consentAtRecording: result.datasetEligible,
      }
      return result
    })
  }

  beforeEach(async () => {
    setActivePinia(createPinia())
    vi.mocked(recordRiskFeedback).mockReset()
    saved = null
    read.mockReset().mockImplementation(async () => assessmentResponse(saved))
    vi.stubGlobal('fetch', read)
    vi.mocked(fetchMe).mockResolvedValue({
      canCreateOrganization: false,
      user: {
        emailVerifiedAt: null,
        deletionDueAt: null,
        id: 'u',
        email: 'a@b.c',
        displayName: 'A',
        status: 'ACTIVE',
        createdAt: '',
        updatedAt: '',
      },
      memberships: [{ tenantId: 'tenant-a', organizationName: 'A', role: 'MANAGER' }],
    })
    await useSessionStore().bootstrap()
    queryClient = new QueryClient()
  })
  afterEach(() => {
    queryClient.clear()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  async function mountPanel(isActive = true, ready = true) {
    const wrapper = mount(RiskFeedbackPanel, {
      props: { tenantId: 'tenant-a', riskId: 'risk-1', isActive },
      // Панель ссылается на экран согласия, поэтому нужен маршрутизатор.
      global: {
        plugins: [
          [VueQueryPlugin, { queryClient }],
          createRouter({
            history: createMemoryHistory(),
            routes: [
              {
                path: '/settings/privacy',
                name: 'settings-privacy',
                component: { template: '<div />' },
              },
            ],
          }),
        ],
      },
      attachTo: document.body,
    })
    if (ready)
      await vi.waitFor(() => expect(wrapper.text()).not.toContain('Загружаем сохранённую оценку'))
    return wrapper
  }

  it('требует выбрать оценку и причину для ложного срабатывания', async () => {
    const wrapper = await mountPanel()
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(recordRiskFeedback).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Выберите оценку')

    await wrapper.get('input[value="FALSE_POSITIVE"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(recordRiskFeedback).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Укажите причину ложного срабатывания')
    expect(wrapper.text()).toContain('Риск закроется')
    wrapper.unmount()
  })

  it('подтверждение риска записывается сразу и показывает историческое согласие из чтения', async () => {
    recordSuccessfulWrite(feedbackOf({ datasetEligible: false }))
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const wrapper = await mountPanel()
    await wrapper.get('input[value="TRUE_POSITIVE"]').setValue(true)
    await wrapper.get('textarea[name="feedbackNote"]').setValue('  Клиент правда ждал  ')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(recordRiskFeedback).toHaveBeenCalledWith('tenant-a', 'risk-1', {
      verdict: 'TRUE_POSITIVE',
      note: 'Клиент правда ждал',
    })
    expect(wrapper.emitted('recorded')).toHaveLength(1)
    expect(wrapper.get('[role="status"]').text()).toContain('Оценка записана')
    expect(wrapper.text()).toContain('Риск подтвердился')
    expect(wrapper.text()).toContain('согласие на использование данных для обучения не действовало')
    const keys = invalidate.mock.calls.map(
      ([filters]) => (filters as { queryKey?: readonly unknown[] } | undefined)?.queryKey,
    )
    expect(keys).toContainEqual(
      ownRiskFeedbackKey({ actorId: 'u', tenantId: 'tenant-a', riskId: 'risk-1' }),
    )
    expect(keys).toContainEqual(['tenant', 'tenant-a', 'precision'])
    expect(keys).toContainEqual(['tenant', 'tenant-a', 'opportunity'])
    expect(wrapper.find('form').exists()).toBe(false)

    await wrapper.get('button').trigger('click')
    expect(wrapper.find('form').exists()).toBe(true)
    wrapper.unmount()
  })

  it('ложное срабатывание на активном риске идёт через подтверждение и предупреждает о сделке', async () => {
    recordSuccessfulWrite(feedbackOf({ verdict: 'FALSE_POSITIVE', reason: 'NOT_A_LEAD' }))
    const wrapper = await mountPanel(true)
    await wrapper.get('input[value="FALSE_POSITIVE"]').setValue(true)
    await wrapper.get('select[name="feedbackReason"]').setValue('NOT_A_LEAD')
    expect(wrapper.text()).toContain('закрыта как потерянная')
    expect(wrapper.get('button[type="submit"]').text()).toBe('Записать и закрыть риск')
    await wrapper.get('form').trigger('submit')
    await settle()
    expect(recordRiskFeedback).not.toHaveBeenCalled()
    const dialog = body().get('[role="dialog"]')
    expect(dialog.text()).toContain('Закрыть риск как ложное срабатывание?')
    expect(dialog.text()).toContain('сделка будет закрыта как потерянная')
    await dialog
      .findAll('button')
      .find((button) => button.text() === 'Закрыть риск')!
      .trigger('click')
    await settle()
    expect(recordRiskFeedback).toHaveBeenCalledWith('tenant-a', 'risk-1', {
      verdict: 'FALSE_POSITIVE',
      reason: 'NOT_A_LEAD',
    })
    expect(wrapper.text()).toContain('Ложное срабатывание · Это не клиент')
    expect(wrapper.text()).toContain('действовало согласие на использование данных для обучения')
    wrapper.unmount()
  })

  it('закрытый риск без оценки в текущем экземпляре не предлагает отправку', async () => {
    const wrapper = await mountPanel(false)
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.find('input[value="FALSE_POSITIVE"]').exists()).toBe(false)
    expect(recordRiskFeedback).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('после закрытия показывает текущий подтверждённый вердикт без новой формы', async () => {
    recordSuccessfulWrite(feedbackOf())
    const wrapper = await mountPanel()
    await wrapper.get('input[value="TRUE_POSITIVE"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await settle()
    await wrapper.setProps({ isActive: false })
    expect(wrapper.text()).toContain('Оценка записана')
    expect(wrapper.text()).not.toContain('Оценить ещё раз')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(recordRiskFeedback).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('запоздавший ответ не показывает оценку после ухода из исходного риска', async () => {
    let finish!: (result: RiskFeedback) => void
    vi.mocked(recordRiskFeedback).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const wrapper = await mountPanel()
    await wrapper.get('input[value="TRUE_POSITIVE"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(recordRiskFeedback).toHaveBeenCalledTimes(1))
    await wrapper.setProps({ riskId: 'risk-2' })
    await wrapper.setProps({ riskId: 'risk-1' })
    finish(feedbackOf())
    await settle()
    expect(wrapper.text()).not.toContain('Оценка записана')
    expect(wrapper.emitted('recorded')).toBeUndefined()
    expect(wrapper.find('form').exists()).toBe(true)
    wrapper.unmount()
  })

  it('различает загрузку, отсутствие и ошибку, затем повторяет чтение', async () => {
    let finish!: (result: Response) => void
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const wrapper = await mountPanel(false, false)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Загружаем сохранённую оценку'))
    finish(assessmentResponse(null, 500))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Не удалось загрузить оценку'))
    expect(wrapper.text()).not.toContain('Оценка записана')
    await wrapper.get('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toBe(''))
    expect(read).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it.each([401, 403])('GET %s блокирует старый кэш после повторного открытия', async (status) => {
    saved = { verdict: 'FALSE_POSITIVE', reason: 'NOT_A_LEAD', consentAtRecording: true }
    const first = await mountPanel(false)
    expect(first.text()).toContain('Ложное срабатывание · Это не клиент')
    first.unmount()

    let rejectAccess!: (result: Response) => void
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          rejectAccess = resolve
        }),
    )
    const current = await mountPanel(true, false)
    await vi.waitFor(() => expect(current.text()).toContain('Загружаем сохранённую оценку'))
    expect(current.text()).not.toContain('Это не клиент')
    rejectAccess(assessmentResponse(null, status))
    await vi.waitFor(() =>
      expect(current.text()).toContain(status === 401 ? 'Сессия завершена' : 'Раздел недоступен'),
    )
    expect(current.text()).not.toContain('Это не клиент')
    expect(current.find('form').exists()).toBe(false)
    current.unmount()
  })

  it('смена actor и tenant отбрасывает поздний GET, права гасят видимую оценку', async () => {
    const session = useSessionStore()
    const actor = session.user!
    const memberships = [
      ...session.memberships,
      { tenantId: 'tenant-b', organizationName: 'B', role: 'MANAGER' as const },
    ]
    session.$patch({ memberships })
    let late!: (result: Response) => void
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve
        }),
    )
    const wrapper = await mountPanel(false, false)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))

    session.$patch({ user: { ...actor, id: 'other-actor' } })
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(session.selectTenant('tenant-b')).toBe(true)
    saved = { verdict: 'TRUE_POSITIVE', reason: null, consentAtRecording: true }
    await wrapper.setProps({ tenantId: 'tenant-b', riskId: 'risk-2' })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Риск подтвердился'))
    late(
      assessmentResponse({
        verdict: 'FALSE_POSITIVE',
        reason: 'NOT_A_LEAD',
        consentAtRecording: false,
      }),
    )
    await settle()
    expect(wrapper.text()).not.toContain('Это не клиент')
    expect(wrapper.text()).toContain('На момент записи действовало согласие')
    expect(
      read.mock.calls.map(([request]) => [
        request.headers.get('X-Tenant-ID'),
        new URL(request.url).pathname,
      ]),
    ).toEqual([
      ['tenant-a', '/api/v1/risks/risk-1/feedback'],
      ['tenant-a', '/api/v1/risks/risk-1/feedback'],
      ['tenant-b', '/api/v1/risks/risk-2/feedback'],
    ])
    expect(
      queryClient.getQueryData(
        ownRiskFeedbackKey({ actorId: 'u', tenantId: 'tenant-a', riskId: 'risk-1' }),
      ),
    ).toBeUndefined()
    const currentKey = ownRiskFeedbackKey({
      actorId: 'other-actor',
      tenantId: 'tenant-b',
      riskId: 'risk-2',
    })
    expect(queryClient.getQueryData(currentKey)).toEqual({ feedback: saved })
    session.$patch({ memberships: [] })
    await vi.waitFor(() => expect(wrapper.text()).toBe(''))
    expect(read).toHaveBeenCalledTimes(3)
    wrapper.unmount()
  })

  it.each(['risks.read', 'risks.manage'] as const)(
    'без %s не читает и не открывает редактор',
    async (permission) => {
      const session = useSessionStore()
      const can = session.can.bind(session)
      const guard = vi
        .spyOn(session, 'can')
        .mockImplementation((value) => value !== permission && can(value))
      const wrapper = await mountPanel()
      expect(wrapper.text()).toBe('')
      expect(wrapper.find('form').exists()).toBe(false)
      expect(read).not.toHaveBeenCalled()
      wrapper.unmount()
      guard.mockRestore()
    },
  )

  it('поздний POST из другой компании инвалидирует только исходный ключ без запроса', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    let finish!: (result: RiskFeedback) => void
    vi.mocked(recordRiskFeedback).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const wrapper = await mountPanel()
    await wrapper.get('input[value="TRUE_POSITIVE"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(recordRiskFeedback).toHaveBeenCalledTimes(1))
    const session = useSessionStore()
    session.$patch({
      memberships: [{ tenantId: 'tenant-b', organizationName: 'B', role: 'MANAGER' }],
    })
    expect(session.selectTenant('tenant-b')).toBe(true)
    await wrapper.setProps({ tenantId: 'tenant-b', riskId: 'risk-2' })
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    finish(feedbackOf())
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1))
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ownRiskFeedbackKey({ actorId: 'u', tenantId: 'tenant-a', riskId: 'risk-1' }),
      exact: true,
      refetchType: 'none',
    })
    expect(read).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('recorded')).toBeUndefined()
    expect(wrapper.text()).not.toContain('Оценка записана')
    wrapper.unmount()
  })

  it('запрет сервера скрывает форму, серверный текст остаётся недоступен', async () => {
    vi.mocked(recordRiskFeedback).mockRejectedValue(
      new ApiError({ httpStatus: 403, code: 'FORBIDDEN', message: 'raw', traceId: 't-7' }),
    )
    const wrapper = await mountPanel()
    await wrapper.get('input[value="TRUE_POSITIVE"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await settle()
    const alert = wrapper.get('[role="alert"]')
    expect(alert.text()).toContain('Раздел недоступен')
    expect(alert.text()).toContain('t-7')
    expect(alert.text()).not.toContain('raw')
    expect(wrapper.find('form').exists()).toBe(false)
    wrapper.unmount()
  })
})
