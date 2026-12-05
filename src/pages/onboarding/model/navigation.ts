import { computed, inject, onScopeDispose, provide, shallowRef, toValue, watch } from 'vue'
import type { ComputedRef, InjectionKey, MaybeRefOrGetter } from 'vue'
import {
  fetchOnboardingStatus,
  fetchOrganizationTariff,
  isOnboardingStepDone,
  type OnboardingStatus,
  type OnboardingStepKey,
} from '@/entities/organization'

export type OnboardingFacts = {
  status: OnboardingStatus
  tariff: Awaited<ReturnType<typeof fetchOrganizationTariff>>
}

export type OnboardingViewer = { userId: string; tenantId: string; role: 'OWNER' | 'MANAGER' }

export type OnboardingNavigationRequest = { viewer: OnboardingViewer; route: string }

export function needsOnboardingTariff(facts: OnboardingFacts): boolean {
  return (
    (facts.tariff.required && !facts.tariff.assignment) ||
    facts.status.nextStep === 'TARIFF' ||
    facts.status.steps.some((step) => step.key === 'TARIFF' && step.required && !step.done)
  )
}

export function nextOnboardingStep(facts: OnboardingFacts): OnboardingStepKey | null {
  if (needsOnboardingTariff(facts)) return 'TARIFF'
  return (
    facts.status.steps.find((step) => step.required && !step.done && step.key !== 'TARIFF')?.key ??
    null
  )
}

/** Existing sources can be revisited when an active service was removed later. */
export function canVisitOnboardingStep(facts: OnboardingFacts, step: OnboardingStepKey): boolean {
  if (step === 'ORGANIZATION' || step === 'TARIFF') return true
  if (needsOnboardingTariff(facts)) return false
  return isOnboardingStepDone(facts.status, step) || nextOnboardingStep(facts) === step
}

type ReadScope = {
  request: OnboardingNavigationRequest
  controller: AbortController
}

type RefreshOptions = { inlineError?: boolean }

type Navigation = {
  facts: ComputedRef<OnboardingFacts | null>
  refresh: (options?: RefreshOptions) => Promise<OnboardingFacts | null>
}

const navigationKey: InjectionKey<Navigation> = Symbol('onboarding-navigation')

export function provideOnboardingNavigation(
  request: MaybeRefOrGetter<OnboardingNavigationRequest | null>,
  navigate: (facts: OnboardingFacts, viewer: OnboardingViewer) => Promise<void>,
) {
  const snapshot = shallowRef<{
    request: OnboardingNavigationRequest
    facts: OnboardingFacts
  } | null>(null)
  const failed = shallowRef<{ request: OnboardingNavigationRequest; error: unknown } | null>(null)
  const reading = shallowRef<ReadScope | null>(null)
  const facts = computed(() =>
    snapshot.value?.request === toValue(request) ? (snapshot.value?.facts ?? null) : null,
  )
  const failure = computed(() => (failed.value?.request === toValue(request) ? failed.value : null))
  const pending = computed(
    () => reading.value !== null && reading.value.request === toValue(request),
  )

  async function refresh(options?: RefreshOptions): Promise<OnboardingFacts | null> {
    const target = toValue(request)
    if (!target) return null

    reading.value?.controller.abort()
    const scope = { request: target, controller: new AbortController() }
    reading.value = scope
    failed.value = null
    const current = () => reading.value === scope && toValue(request) === target

    try {
      const { tenantId } = target.viewer
      const [status, tariff] = await Promise.all([
        fetchOnboardingStatus(tenantId, scope.controller.signal),
        fetchOrganizationTariff(tenantId, scope.controller.signal),
      ])
      if (!current()) return null
      const result = { status, tariff }
      await navigate(result, target.viewer)
      if (!current()) return null
      snapshot.value = { request: target, facts: result }
      return result
    } catch (error) {
      if (current()) {
        scope.controller.abort()
        if (options?.inlineError) throw error
        snapshot.value = null
        failed.value = { request: target, error }
      }
      return null
    } finally {
      if (current()) reading.value = null
    }
  }

  watch(
    () => toValue(request),
    (target) => {
      reading.value?.controller.abort()
      reading.value = null
      snapshot.value = null
      failed.value = null
      if (target) void refresh()
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    reading.value?.controller.abort()
    reading.value = null
  })
  provide(navigationKey, { facts, refresh })
  return { facts, failure, pending, refresh }
}

export function useOnboardingNavigation() {
  return inject(navigationKey, null)
}
