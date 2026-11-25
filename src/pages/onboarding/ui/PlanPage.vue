<script setup lang="ts">
import { ref } from 'vue'
import type { Schema } from '@/shared/api'
import { useRouter, useRoute } from 'vue-router'
import { TariffSelection } from '@/features/organization/select-tariff'
import { useOnboardingState } from '../model/state'
const router = useRouter()
const route = useRoute()
const state = useOnboardingState()
const previousSelection = route.query.from === 'locations' ? (state?.tariff.value ?? null) : null
const command =
  state?.tariffCommand ?? ref<{ body: Schema<'SelectTariff'>; key: string } | null>(null)
</script>
<template>
  <TariffSelection
    v-model:command="command"
    :initial-selection="
      command?.body.tariffId ??
      (route.query.from === 'locations' ? null : (state?.tariff.value ?? null))
    "
    :previous-selection="previousSelection"
    :comparison="route.query.from === 'locations'"
    @selected="state && (state.tariff.value = $event)"
    @complete="router.push({ name: 'onboarding-location' })"
    @cancel="
      router.push({
        name:
          route.query.from === 'locations' && $event ? 'onboarding-location' : 'onboarding-company',
      })
    "
  />
</template>
