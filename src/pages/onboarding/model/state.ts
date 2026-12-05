/** Состояние форм хранится в памяти в мастере и во время возврата через аккаунт. */
import {
  effectScope,
  inject,
  onScopeDispose,
  provide,
  shallowRef,
  watch,
  type EffectScope,
  type InjectionKey,
} from 'vue'
import { useRouter, type Router } from 'vue-router'
import { hasAccountComparison } from '@/shared/lib'
import type { Schema } from '@/shared/api'
import { useSessionStore } from '@/entities/session'
import type { CreateOrganizationValues } from '@/features/create-organization'
import type { ServiceValues } from '@/features/services/manage-services'
import { useLocationStep } from './location-step'

function createState() {
  const session = useSessionStore()
  const tariff = shallowRef<Schema<'TariffId'> | null>(null)
  const tariffCommand = shallowRef<{
    body: Schema<'SelectTariff'>
    key: string
    accepted?: true
    firstAssignment?: Schema<'TariffAssignment'>
  } | null>(null)
  const tariffOrigin = shallowRef<'channel' | null>(null)
  const channelVisited = shallowRef(false)
  const company = shallowRef<CreateOrganizationValues>()
  const service = shallowRef<ServiceValues>()
  watch(
    () =>
      `${session.user?.id ?? ''}|${session.tenantId ?? ''}|${session.role ?? ''}|${session.canCreateOrganization}`,
    () => {
      tariff.value = null
      tariffCommand.value = null
      tariffOrigin.value = null
      channelVisited.value = false
      company.value = undefined
      service.value = undefined
    },
    { flush: 'sync' },
  )
  return {
    tariff,
    tariffCommand,
    tariffOrigin,
    channelVisited,
    company,
    service,
    location: useLocationStep({
      tenantId: () => session.tenantId,
      userId: () => session.user?.id ?? null,
      role: () => session.role,
    }),
  }
}
const stateKey: InjectionKey<ReturnType<typeof createState>> = Symbol('onboarding-state')
const active = new WeakMap<Router, { state: ReturnType<typeof createState>; scope: EffectScope }>()

export function provideOnboardingState(): ReturnType<typeof createState> {
  const router = useRouter()
  const session = useSessionStore()
  let journey = active.get(router)
  if (!journey) {
    const scope = effectScope(true)
    const state = scope.run(createState)!
    journey = { state, scope }
    active.set(router, journey)
    const stopOutsideJourney = router.afterEach((to, from, failure) => {
      if (failure) return
      if (from.name === 'onboarding-plan' && to.name !== 'onboarding-plan') {
        state.tariffOrigin.value = null
      }
      const comparison =
        to.name === 'settings-tariff' &&
        to.query.from === 'account' &&
        session.can('organization.manage') &&
        hasAccountComparison(router, {
          userId: session.user?.id ?? null,
          tenantId: session.tenantId,
        })
      if (to.name === 'account' || to.meta.onboardingStep || to.name === 'onboarding' || comparison)
        return
      active.delete(router)
      scope.stop()
    })
    scope.run(() => onScopeDispose(stopOutsideJourney))
  }
  provide(stateKey, journey.state)
  const scope = journey.scope
  onScopeDispose(() => {
    const route = router.currentRoute.value
    if (
      route.name === 'settings-tariff' &&
      route.query.from === 'account' &&
      session.can('organization.manage') &&
      hasAccountComparison(router, { userId: session.user?.id ?? null, tenantId: session.tenantId })
    )
      return
    if (active.get(router)?.scope === scope) active.delete(router)
    scope.stop()
  })
  return journey.state
}
export function useOnboardingState() {
  return inject(stateKey, null)
}
