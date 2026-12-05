<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Schema } from '@/shared/api'
import { useRouter, useRoute } from 'vue-router'
import { isOnboardingStepDone } from '@/entities/organization'
import { useSessionStore } from '@/entities/session'
import { TariffSelection } from '@/features/organization/select-tariff'
import {
  canVisitOnboardingStep,
  needsOnboardingTariff,
  useOnboardingNavigation,
} from '../model/navigation'
import { useOnboardingState } from '../model/state'

const router = useRouter()
const route = useRoute()
const state = useOnboardingState()
const session = useSessionStore()
const navigation = useOnboardingNavigation()
const tariffGate = computed(() => {
  const facts = navigation?.facts.value
  if (!facts || !needsOnboardingTariff(facts)) return null
  return facts.tariff.assignment ? 'inconsistent' : 'required'
})
const origin = computed(() => {
  if (route.query.from === 'locations') return 'locations'
  if (
    route.query.from === 'channel' &&
    state?.tariffOrigin.value === 'channel' &&
    session.can('organization.manage') &&
    session.can('integration.manage')
  )
    return 'channel'
  return null
})
const previousSelection = origin.value ? (state?.tariff.value ?? null) : null
const command =
  state?.tariffCommand ??
  ref<{
    body: Schema<'SelectTariff'>
    key: string
    accepted?: true
    firstAssignment?: Schema<'TariffAssignment'>
  } | null>(null)
const continuing = ref(false)

function cancel(canContinue: boolean) {
  const facts = navigation?.facts.value
  if (
    canContinue &&
    origin.value === 'channel' &&
    facts &&
    canVisitOnboardingStep(facts, 'CHANNEL')
  )
    return router.push({ name: 'onboarding-channel' })
  return router.push({
    name:
      canContinue && origin.value === 'locations' ? 'onboarding-location' : 'onboarding-company',
  })
}

const context = computed(() => [session.user?.id, session.tenantId, session.role, route.fullPath])

async function checkFirstSelection(
  expected: Schema<'TariffAssignment'>,
  prepareNavigation?: (path: string) => void,
): Promise<{ tariff: Schema<'OrganizationTariff'>; matched: boolean }> {
  const scope = context.value
  const facts = await navigation?.refresh({ inlineError: true })
  const actual = facts?.tariff.assignment
  const matched =
    actual?.tenantId === expected.tenantId &&
    actual.tariffId === expected.tariffId &&
    actual.termsVersion === expected.termsVersion &&
    actual.revision === expected.revision
  const isCurrent = () =>
    scope === context.value &&
    origin.value === null &&
    session.can('organization.manage') &&
    session.can('location.manage')
  if (
    !isCurrent() ||
    !facts ||
    !isOnboardingStepDone(facts.status, 'TARIFF') ||
    !canVisitOnboardingStep(facts, 'LOCATION') ||
    !actual ||
    actual.tenantId !== session.tenantId ||
    (prepareNavigation && !matched)
  )
    throw new Error('Не подтверждены назначение и доступ к шагу «Точка и график»')

  if (prepareNavigation) {
    const target = { name: 'onboarding-location' }
    const destination = router.resolve(target).fullPath
    const removeGuard = router.beforeResolve((to) => to.fullPath !== destination || isCurrent())
    try {
      prepareNavigation(destination)
      const failure = await router.push(target)
      if (failure || router.currentRoute.value.fullPath !== destination)
        throw failure ?? new Error('Маршрут «Точка и график» недоступен')
    } finally {
      removeGuard()
    }
  }
  return { tariff: facts.tariff, matched }
}

async function complete() {
  if (continuing.value || !session.can('organization.manage')) return
  const source = origin.value
  const scope = context.value
  continuing.value = true
  try {
    const facts = await navigation?.refresh()
    if (
      scope !== context.value ||
      !session.can('organization.manage') ||
      (navigation && (!facts || needsOnboardingTariff(facts))) ||
      source !== origin.value
    )
      return
    const returnToChannel =
      source === 'channel' && facts && canVisitOnboardingStep(facts, 'CHANNEL')
    await router.push({ name: returnToChannel ? 'onboarding-channel' : 'onboarding-location' })
  } finally {
    continuing.value = false
  }
}
</script>

<template>
  <TariffSelection
    v-model:command="command"
    :initial-selection="command?.body.tariffId ?? (origin ? null : (state?.tariff.value ?? null))"
    :previous-selection="previousSelection"
    :comparison="origin !== null"
    :comparison-source="origin === 'channel' ? 'Источник сообщений' : undefined"
    :continue-label="origin === 'channel' ? 'К источнику сообщений' : undefined"
    :continuing="continuing"
    :refresh-status="navigation?.refresh"
    :tariff-gate="tariffGate"
    :check-first-selection="navigation ? checkFirstSelection : undefined"
    @selected="state && (state.tariff.value = $event)"
    @complete="complete"
    @cancel="cancel"
  />
</template>
