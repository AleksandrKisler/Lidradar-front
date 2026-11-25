<script setup lang="ts">
/** Layout V2; формы и их черновики остаются в существующем контексте мастера. */
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { accountOriginLocation } from '@/shared/lib'
import { UiAccessDenied } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import {
  useOnboardingQuery,
  useOnboardingTariff,
  ONBOARDING_STEP_ORDER,
  type OnboardingStepKey,
} from '@/entities/organization'
import { AccountDeletionBanner } from '@/features/auth-session'
import { AccountHeader } from '@/widgets/account-header'
import { OnboardingProgress } from '@/widgets/onboarding-progress'
import {
  provideOnboardingState,
  routeForStep,
  onboardingBackground,
  OnboardingStepSkeleton,
  TariffWaitingPage,
} from '@/pages/onboarding'

import {
  accountBackgroundDesktop,
  accountBackgroundDesktopPersonal,
  accountBackgroundTablet,
  accountBackgroundTabletPersonal,
  accountBackgroundMobile,
  accountBackgroundMobileManager,
  accountBackgroundMobilePersonal,
} from '@/pages/account'

const props = defineProps<{ loadingStep?: OnboardingStepKey }>()
const session = useSessionStore()
const route = useRoute()
const router = useRouter()
provideOnboardingState()
const account = computed(() => route.name === 'account')
const background = computed(() => {
  if (!account.value) return { backgroundImage: `url(${onboardingBackground})` }
  return {
    '--account-glow-wide': `url(${session.hasTenant ? accountBackgroundDesktop : accountBackgroundDesktopPersonal})`,
    '--account-glow-tablet': `url(${session.hasTenant ? accountBackgroundTablet : accountBackgroundTabletPersonal})`,
    '--account-glow-mobile': `url(${
      session.role === 'OWNER'
        ? accountBackgroundMobile
        : session.role === 'MANAGER'
          ? accountBackgroundMobileManager
          : accountBackgroundMobilePersonal
    })`,
  }
})
const loading = computed(() => props.loadingStep !== undefined)
const tariffLocationLayout = computed(() =>
  ['TARIFF', 'LOCATION'].includes(props.loadingStep ?? route.meta.onboardingStep ?? ''),
)
const status = useOnboardingQuery(() => (loading.value || account.value ? null : session.tenantId))
const denied = computed(
  () => route.meta.permission !== undefined && !session.can(route.meta.permission),
)
const { canContinue: canReturnToLocation } = useOnboardingTariff(
  () =>
    !loading.value &&
    !denied.value &&
    route.name === 'onboarding-plan' &&
    route.query.from === 'locations'
      ? session.tenantId
      : null,
  { catalog: false },
)
const accountBack = computed(() => {
  if (!account.value) return undefined
  return accountOriginLocation(
    router,
    { userId: session.user?.id ?? null, tenantId: session.tenantId },
    (target) =>
      session.isAuthenticated &&
      (target.meta.access !== 'tenant' || session.hasTenant) &&
      (!target.meta.permission || session.can(target.meta.permission)) &&
      (target.name !== 'sandbox' || session.sandboxEnabled) &&
      (target.name !== 'onboarding-company' ||
        (target.query.new === '1'
          ? session.canCreateOrganization
          : (session.canCreateOrganization || session.can('organization.manage')) &&
            (target.query.company === undefined || target.query.company === session.tenantId))),
  )
})
const backTo = computed(() => {
  if (loading.value || !route.meta.onboardingStep) return undefined
  if (
    route.meta.onboardingStep === 'TARIFF' &&
    route.query.from === 'locations' &&
    canReturnToLocation.value
  )
    return { name: routeForStep('LOCATION') }
  const steps: readonly OnboardingStepKey[] = ONBOARDING_STEP_ORDER.filter(
    (key) => key !== 'TELEGRAM_LINK',
  )
  const index = steps.indexOf(route.meta.onboardingStep)
  const previous = index > 0 ? steps[index - 1] : undefined
  return previous
    ? {
        name: routeForStep(previous),
        ...(route.meta.onboardingStep === 'LOCATION' && previous === 'TARIFF'
          ? { query: { from: 'locations' } }
          : {}),
      }
    : undefined
})
function selectStep(step: OnboardingStepKey): void {
  void router.push({ name: routeForStep(step) })
}
</script>

<template>
  <TariffWaitingPage v-if="!loading && denied && route.name === 'onboarding-plan'" />
  <div
    v-else
    class="vnext onboarding-layout min-h-dvh"
    :class="{ 'onboarding-plan-location': tariffLocationLayout, 'account-layout': account }"
    :style="background"
  >
    <AccountHeader :loading="loading" :back-to="backTo" :account="account" />
    <AccountDeletionBanner v-if="!loading" />
    <main
      v-if="account"
      id="main"
      class="account-content mx-auto w-[calc(100%-32px)] max-w-[840px] pt-6 pb-10 md:w-[calc(100%-112px)] md:pt-11 md:pb-14 lg:pt-[78px] lg:pb-16"
    >
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="session.user?.id ?? ''" :back-to="accountBack" />
      </RouterView>
    </main>
    <main v-else id="main" class="mx-auto w-full max-w-[904px] px-4 pb-28 md:px-8 md:pt-7 md:pb-8">
      <OnboardingProgress
        :status="loading ? null : (status.data.value ?? null)"
        :current="loadingStep ?? route.meta.onboardingStep ?? null"
        :disabled="loading"
        @select="selectStep"
      />
      <div class="onboarding-content mt-5 min-w-0 md:mt-[52px]">
        <OnboardingStepSkeleton v-if="loadingStep" :step="loadingStep" />
        <UiAccessDenied
          v-else-if="denied"
          back-label="Вернуться в Radar"
          @back="router.push({ name: 'radar' })"
        />
        <RouterView v-else :key="session.user?.id ?? ''" />
      </div>
    </main>
  </div>
</template>

<style scoped>
.onboarding-layout {
  background-color: var(--color-canvas);
  background-size: cover;
  background-position: center top;
}
.account-layout {
  background-image:
    var(--account-glow-mobile),
    linear-gradient(97.73deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  background-size: 100% 100%;
  background-repeat: no-repeat;
}
@media (min-width: 768px) {
  .account-layout {
    background-image:
      var(--account-glow-tablet),
      linear-gradient(112.46deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  }
}
@media (min-width: 1024px) {
  .account-layout {
    background-image:
      var(--account-glow-wide),
      linear-gradient(123.82deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  }
}
.onboarding-content :deep([data-testid='page-intro-title']) {
  font-size: 32px;
  line-height: 40px;
}
.onboarding-content :deep([data-testid='page-intro-title'] + p) {
  font-size: 17px;
  line-height: 24px;
}
.onboarding-content :deep(.onboarding-actions) {
  margin-top: 36px;
}
@media (min-width: 768px) {
  .onboarding-content {
    min-height: calc(100dvh - 292px);
  }
  .onboarding-content :deep(> div) {
    display: flex;
    flex-direction: column;
    min-height: calc(100dvh - 292px);
  }
  .onboarding-content :deep(.onboarding-actions) {
    margin-top: auto;
    padding-top: 36px;
  }
}
@media (max-width: 767px) {
  .onboarding-content {
    margin-top: 18px;
  }
  .onboarding-layout :deep(nav[aria-label='Шаги начала работы'] > div:first-child) {
    height: 22px;
  }
  .onboarding-layout:not(.account-layout) :deep(header) {
    min-height: 56px;
    gap: 12px;
    padding-top: 6px;
    padding-bottom: 6px;
  }
  .onboarding-layout:not(.account-layout) :deep([data-testid='account-display-name']) {
    display: none;
  }
  .onboarding-content :deep([data-testid='page-intro-title']) {
    font-size: 26px;
    line-height: 32px;
    text-align: left;
  }
  .onboarding-content :deep([data-testid='page-intro-title'] + p) {
    font-size: 16px;
    line-height: 22px;
    text-align: left;
  }
  .onboarding-content :deep(.onboarding-actions) {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 10;
    margin: 0;
    padding: 10px 16px 24px;
    border-top: 1px solid var(--color-line);
    background: var(--color-paper);
  }
}
</style>

<style scoped>
@media (min-width: 768px) {
  .onboarding-plan-location {
    display: flex;
    flex-direction: column;
  }
  .onboarding-plan-location > main {
    display: flex;
    flex: 1;
    flex-direction: column;
    padding-bottom: 40px;
  }
  .onboarding-plan-location .onboarding-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
  .onboarding-plan-location .onboarding-content :deep(> div) {
    flex: 1;
    min-height: 0;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .onboarding-plan-location > main {
    padding-top: 8px;
  }
  .onboarding-plan-location .onboarding-content {
    margin-top: 32px;
  }
}
</style>
