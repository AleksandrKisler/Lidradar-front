<script setup lang="ts">
import { computed } from 'vue'
import { UiPageIntro, UiSkeleton } from '@/shared/ui'
import type { OnboardingStepKey } from '@/entities/organization'
import CompanyPage from './CompanyPage.vue'

const props = defineProps<{ step: OnboardingStepKey }>()
const step = computed(() => (props.step === 'TELEGRAM_LINK' ? 'CHANNEL' : props.step))
const titles = {
  TARIFF: 'Выберите тариф',
  LOCATION: 'Точка и график',
  SERVICES: 'Добавьте основные услуги',
  CHANNEL: 'Источник сообщений',
}
const descriptions = {
  TARIFF: 'В закрытой бете доступ стоит 0 ₽ на любом тарифе.',
  LOCATION: 'Время ожидания ответа учитывается только в рабочие часы точки.',
  SERVICES: 'Цены из каталога помогут оценить потенциальную выручку студии.',
  CHANNEL: 'Выберите, откуда LidRadar будет получать переписку.',
}
</script>

<template>
  <CompanyPage v-if="step === 'ORGANIZATION'" loading data-testid="onboarding-step-skeleton" />
  <div v-else data-testid="onboarding-step-skeleton">
    <UiPageIntro
      :title="titles[step]"
      :description="descriptions[step]"
      :wide="step === 'LOCATION' || step === 'SERVICES'"
      :class="{ 'items-start text-left md:items-center md:text-center': step === 'CHANNEL' }"
    />
    <p class="sr-only" role="status">Проверяем сессию…</p>
    <div aria-hidden="true">
      <div v-if="step === 'TARIFF'" class="grid gap-3 md:grid-cols-3">
        <div
          v-for="plan in 3"
          :key="plan"
          class="flex flex-col gap-4 rounded-card border border-white bg-paper/50 p-6"
        >
          <UiSkeleton class="h-5 w-24" />
          <UiSkeleton class="h-8 w-20" />
          <UiSkeleton v-for="line in 3" :key="line" class="h-3 w-4/5" />
        </div>
      </div>

      <div v-else-if="step === 'LOCATION'" class="grid gap-4 md:grid-cols-[minmax(0,1fr)_2.3fr]">
        <div class="flex flex-col gap-4 rounded-card bg-paper p-4">
          <UiSkeleton class="h-4 w-28" />
          <UiSkeleton class="h-input w-full" />
        </div>
        <div class="flex flex-col gap-3 rounded-card bg-paper p-4 md:p-6">
          <UiSkeleton class="h-5 w-40" />
          <div v-for="day in 7" :key="day" class="grid grid-cols-[1fr_2fr_2fr] items-center gap-2">
            <UiSkeleton class="h-3 w-1/2" />
            <UiSkeleton class="h-9 w-full" />
            <UiSkeleton class="h-9 w-full" />
          </div>
        </div>
      </div>

      <div v-else-if="step === 'SERVICES'" class="grid gap-4">
        <div class="flex flex-col gap-4 rounded-card bg-paper p-4 md:p-6">
          <UiSkeleton class="h-5 w-40" />
          <div class="grid grid-cols-[2fr_1fr_1fr] gap-3 border-t border-line pt-4">
            <UiSkeleton v-for="column in 3" :key="column" class="h-3 w-4/5" />
          </div>
        </div>
        <div class="flex flex-col gap-4 rounded-card bg-paper p-4 md:p-6">
          <UiSkeleton class="h-5 w-28" />
          <div class="grid gap-3 md:grid-cols-[2fr_1fr]">
            <UiSkeleton v-for="field in 2" :key="field" class="h-input w-full" />
          </div>
          <div class="grid grid-cols-2 gap-3 md:w-1/2">
            <UiSkeleton v-for="field in 2" :key="field" class="h-input w-full" />
          </div>
        </div>
      </div>

      <div v-else class="grid gap-4">
        <div class="grid w-full max-w-[516px] grid-cols-4 gap-2 rounded-card bg-paper/50 p-1.5">
          <UiSkeleton v-for="tab in 4" :key="tab" class="h-10 rounded-full" />
        </div>
        <div class="flex flex-col gap-4 rounded-card border border-line bg-paper p-4 md:p-6">
          <UiSkeleton class="h-5 w-52 max-w-full" />
          <div class="grid gap-3 md:grid-cols-[1fr_2fr]">
            <UiSkeleton v-for="field in 2" :key="field" class="h-input w-full" />
          </div>
          <UiSkeleton class="h-input w-full" />
          <UiSkeleton class="h-16 w-full" />
        </div>
      </div>
    </div>
    <div class="onboarding-actions flex justify-end gap-3" aria-hidden="true">
      <UiSkeleton class="hidden h-input w-24 md:block" />
      <UiSkeleton class="h-input w-full md:w-48" />
    </div>
  </div>
</template>
