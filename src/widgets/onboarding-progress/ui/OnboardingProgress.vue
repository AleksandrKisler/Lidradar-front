<script setup lang="ts">
/** Пять экранов V2; личные уведомления не влияют на готовность источника. */
import { computed, ref } from 'vue'
import { UiIcon } from '@/shared/ui'
import {
  ONBOARDING_STEP_ORDER,
  isOnboardingStepDone,
  onboardingStepLabel,
  type OnboardingStatus,
  type OnboardingStepKey,
} from '@/entities/organization'

const props = defineProps<{
  status: OnboardingStatus | null
  current: OnboardingStepKey | null
  disabled?: boolean
  available?: readonly OnboardingStepKey[]
}>()
const emit = defineEmits<{ select: [step: OnboardingStepKey] }>()
const expanded = ref(false)
const steps = computed(() =>
  ONBOARDING_STEP_ORDER.filter((key) => key !== 'TELEGRAM_LINK').map((key, index) => ({
    key,
    number: index + 1,
    label: onboardingStepLabel(key),
    done: isOnboardingStepDone(props.status, key),
    current: key === props.current,
    available:
      props.available?.includes(key) ??
      (isOnboardingStepDone(props.status, key) || key === props.current),
  })),
)
const currentStep = computed(() => steps.value.find((step) => step.current) ?? null)
function select(key: OnboardingStepKey): void {
  expanded.value = false
  emit('select', key)
}
</script>

<template>
  <nav
    aria-label="Шаги начала работы"
    class="relative flex flex-col gap-2 md:items-center md:gap-3"
    @keydown.esc="expanded = false"
  >
    <div class="flex items-center justify-between gap-3">
      <p v-if="currentStep" class="text-sm leading-[22px] font-semibold text-secondary">
        Шаг {{ currentStep.number }} из {{ steps.length }}
      </p>
      <button
        type="button"
        class="flex min-h-[26px] items-center gap-2 text-sm text-link md:hidden"
        :disabled="disabled"
        :aria-expanded="expanded"
        aria-controls="onboarding-all-steps"
        @click="expanded = !expanded"
      >
        Все шаги <UiIcon name="expand-more" class="size-5" />
      </button>
    </div>
    <div class="flex gap-1.5 md:hidden" aria-hidden="true">
      <span
        v-for="step in steps"
        :key="step.key"
        :class="['h-1 flex-1 rounded-full', step.done || step.current ? 'bg-brand' : 'bg-line']"
      />
    </div>
    <div
      :class="[
        'w-full',
        expanded
          ? 'max-md:absolute max-md:top-full max-md:z-20 max-md:mt-2 max-md:rounded-card max-md:border max-md:border-line max-md:bg-paper max-md:p-2 max-md:shadow-lg'
          : 'max-md:hidden',
      ]"
    >
      <div
        class="absolute top-[52px] right-[10%] left-[10%] h-px bg-line max-md:hidden"
        aria-hidden="true"
      />
      <ol id="onboarding-all-steps" class="grid md:grid-cols-5 md:gap-3">
        <li v-for="step in steps" :key="step.key" :aria-current="step.current ? 'step' : undefined">
          <button
            type="button"
            class="relative flex min-h-11 w-full items-center gap-3 rounded-control p-2 text-left disabled:cursor-default md:flex-col md:gap-2 md:p-0 md:text-center"
            :disabled="disabled || !step.available"
            @click="select(step.key)"
          >
            <span
              :class="[
                'relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full border border-white text-base shadow-sm',
                step.done || step.current
                  ? 'bg-brand font-semibold text-white'
                  : 'bg-paper/50 text-ink',
              ]"
              aria-hidden="true"
            >
              <UiIcon v-if="step.done && !step.current" name="check" class="size-5" />
              <template v-else>{{ step.number }}</template>
            </span>
            <span
              :class="[
                'text-sm leading-[22px] md:whitespace-nowrap',
                step.current ? 'font-semibold text-link' : 'text-ink',
              ]"
              aria-hidden="true"
              >{{ step.label }}</span
            >
            <span class="sr-only"
              >{{ step.label }}
              {{ step.current ? 'текущий шаг' : step.done ? 'выполнено' : '' }}</span
            >
          </button>
        </li>
      </ol>
    </div>
  </nav>
</template>
