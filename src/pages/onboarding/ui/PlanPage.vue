<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Schema } from '@/shared/api'
import { useRouter, useRoute } from 'vue-router'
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
  ref<{ body: Schema<'SelectTariff'>; key: string; accepted?: true } | null>(null)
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

async function complete() {
  if (continuing.value || !session.can('organization.manage')) return
  const source = origin.value
  continuing.value = true
  try {
    const facts = await navigation?.refresh()
    if (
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
    @selected="state && (state.tariff.value = $event)"
    @complete="complete"
    @cancel="cancel"
  />
</template>
