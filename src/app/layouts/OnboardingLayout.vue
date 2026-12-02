<script setup lang="ts">
/** Layout V2; формы и их черновики остаются в существующем контексте мастера. */
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { accountOriginLocation } from '@/shared/lib'
import { resolveAccess } from '../router/guards'
import { UiAccessDenied } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import {
  useOnboardingQuery,
  tariffLabel,
  isOnboardingStepDone,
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
  OnboardingReadError,
  TariffWaitingPage,
  canVisitOnboardingStep,
  needsOnboardingTariff,
  nextOnboardingStep,
  provideOnboardingNavigation,
  provideOnboardingTariffAction,
  type OnboardingNavigationRequest,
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
const onboardingState = provideOnboardingState()
const account = computed(() => route.name === 'account')
const background = computed(() => {
  if (!account.value) return { '--onboarding-glow': `url(${onboardingBackground})` }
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
const step = computed(() => props.loadingStep ?? route.meta.onboardingStep)
const pageKey = computed(() => {
  const user = session.user?.id ?? ''
  // В форме компании tenant появляется после создания, до завершения перехода на тариф.
  if (step.value === 'ORGANIZATION') return user
  return `${user}:${session.tenantId ?? ''}:${session.role ?? ''}`
})
const managedRoute = computed(
  () =>
    !loading.value &&
    (route.name === 'onboarding' || (step.value !== undefined && step.value !== 'ORGANIZATION')),
)
const request = computed<OnboardingNavigationRequest | null>((previous) => {
  const { tenantId, role, user, hasTenant, isAuthenticated } = session
  if (!managedRoute.value || !hasTenant || !isAuthenticated || !tenantId || !role || !user)
    return null
  const routeName = String(route.name)
  if (
    previous?.route === routeName &&
    previous.viewer.userId === user.id &&
    previous.viewer.tenantId === tenantId &&
    previous.viewer.role === role
  )
    return previous
  return { viewer: { userId: user.id, tenantId, role }, route: routeName }
})
const denied = computed(() => Boolean(route.meta.permission && !session.can(route.meta.permission)))
const { facts, failure, pending, refresh } = provideOnboardingNavigation(
  request,
  async (value, viewer) => {
    const current = step.value
    const next = nextOnboardingStep(value)
    const resume = route.name === 'onboarding'
    let target: string | undefined
    if (resume && viewer.role === 'MANAGER' && next !== 'TARIFF') {
      target = 'radar'
    } else if (resume || (current && !canVisitOnboardingStep(value, current))) {
      target = routeForStep(next)
    }
    if (target && target !== route.name) {
      const blocked = await router.replace({ name: target })
      if (blocked) throw blocked
    } else if (current === 'CHANNEL' && !denied.value) {
      onboardingState.channelVisited.value = true
    }
  },
)
const companyStatus = useOnboardingQuery(() =>
  !loading.value && step.value === 'ORGANIZATION' && session.hasTenant ? session.tenantId : null,
)
const progressStatus = computed(() => facts.value?.status ?? companyStatus.data.value ?? null)
const waiting = computed(
  () =>
    step.value === 'TARIFF' && denied.value && !!facts.value && needsOnboardingTariff(facts.value),
)
const availableSteps = computed(() =>
  ONBOARDING_STEP_ORDER.filter((candidate) => {
    const permission = router.resolve({ name: routeForStep(candidate) }).meta.permission
    if (permission && !session.can(permission)) return false
    if (candidate === 'CHANNEL' && !session.can('integration.manage')) return false
    if (
      candidate === 'CHANNEL' &&
      step.value === 'SERVICES' &&
      !onboardingState.channelVisited.value &&
      !isOnboardingStepDone(facts.value?.status ?? null, 'CHANNEL')
    ) {
      return false
    }
    if (candidate === step.value) return true
    if (facts.value) return canVisitOnboardingStep(facts.value, candidate)
    return candidate === 'TARIFF' && companyStatus.data.value?.nextStep === 'TARIFF'
      ? true
      : (companyStatus.data.value?.steps.some((item) => item.key === candidate && item.done) ??
          false)
  }),
)
watch(
  () => managedRoute.value && !request.value,
  (missing) => {
    if (!missing) return
    const access = resolveAccess(route, session)
    if (typeof access !== 'boolean') void router.replace(access)
  },
  { immediate: true },
)

const tariffAction = provideOnboardingTariffAction()
const currentTariff = computed(() => facts.value?.tariff.assignment?.tariffId ?? null)
function openTariff(event: MouseEvent): void {
  const action = tariffAction.value
  if (action?.enabled() && event.currentTarget instanceof HTMLElement && !pending.value) {
    action.open(event.currentTarget)
  }
}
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
  if (loading.value || !step.value || (managedRoute.value && !facts.value)) return undefined
  if (
    step.value === 'TARIFF' &&
    route.query.from === 'channel' &&
    onboardingState.tariffOrigin.value === 'channel' &&
    session.can('integration.manage') &&
    facts.value &&
    canVisitOnboardingStep(facts.value, 'CHANNEL')
  )
    return { name: routeForStep('CHANNEL') }
  if (
    route.meta.onboardingStep === 'TARIFF' &&
    route.query.from === 'locations' &&
    facts.value &&
    canVisitOnboardingStep(facts.value, 'LOCATION')
  )
    return { name: routeForStep('LOCATION') }
  const steps: readonly OnboardingStepKey[] = ONBOARDING_STEP_ORDER.filter(
    (key) => key !== 'TELEGRAM_LINK',
  )
  const index = steps.indexOf(step.value)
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
function selectStep(target: OnboardingStepKey): void {
  if (!availableSteps.value.includes(target) || target === step.value) return
  void router.push({
    name: routeForStep(target),
    ...(target === 'TARIFF' && step.value === 'LOCATION' ? { query: { from: 'locations' } } : {}),
  })
}

const scrollHost = ref<HTMLElement | null>(null)
const viewportHeight = ref<number>()
const keyboardInset = ref(0)
const actionsHeight = ref(0)
const shellDimensions = computed(() => ({
  '--onboarding-viewport-height': viewportHeight.value ? `${viewportHeight.value}px` : undefined,
  '--onboarding-keyboard-inset': `${keyboardInset.value}px`,
  '--onboarding-actions-height': `${actionsHeight.value}px`,
}))

onMounted(() => {
  const viewport = window.visualViewport
  if (!viewport) return
  function updateViewport() {
    if (!viewport || viewport.scale !== 1) return
    viewportHeight.value = viewport.height
    keyboardInset.value = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
  }
  updateViewport()
  viewport.addEventListener('resize', updateViewport)
  viewport.addEventListener('scroll', updateViewport)
  cleanupViewport = () => {
    viewport.removeEventListener('resize', updateViewport)
    viewport.removeEventListener('scroll', updateViewport)
  }
})
let cleanupViewport: (() => void) | undefined
onScopeDispose(() => cleanupViewport?.())

watch(
  scrollHost,
  (host, _previous, onCleanup) => {
    actionsHeight.value = 0
    if (!host || typeof ResizeObserver === 'undefined') return
    let actions: HTMLElement | null = null
    const size = new ResizeObserver(() => {
      actionsHeight.value = actions?.offsetHeight ?? 0
    })
    const observeActions = () => {
      const current = host.querySelector<HTMLElement>('.onboarding-actions')
      if (actions === current) return
      size.disconnect()
      actions = current
      actionsHeight.value = actions?.offsetHeight ?? 0
      if (actions) size.observe(actions)
    }
    const children = new MutationObserver(observeActions)
    children.observe(host, { childList: true, subtree: true })
    observeActions()
    onCleanup(() => {
      size.disconnect()
      children.disconnect()
    })
  },
  { flush: 'post' },
)
watch([() => route.hash, facts], async ([hash]) => {
  if (!hash) return
  await nextTick()
  const target = document.getElementById(hash.slice(1))
  if (target && scrollHost.value?.contains(target)) target.scrollIntoView()
})
watch(
  () => route.name,
  () => {
    if (scrollHost.value && !route.hash) scrollHost.value.scrollTop = 0
  },
  { flush: 'post' },
)
</script>

<template>
  <TariffWaitingPage v-if="waiting" />
  <div
    v-else
    class="vnext onboarding-layout min-h-dvh"
    :class="{ 'onboarding-plan-location': tariffLocationLayout, 'account-layout': account }"
    :style="[background, shellDimensions]"
  >
    <AccountHeader :loading="loading" :back-to="backTo" :account="account" :onboarding="!account">
      <template #onboarding-actions>
        <button
          v-if="!account && currentTariff && tariffAction"
          type="button"
          class="hidden min-h-11 text-link hover:underline md:block"
          :disabled="pending || !tariffAction.enabled()"
          aria-haspopup="dialog"
          :aria-label="`Условия тарифа ${tariffLabel(currentTariff)}`"
          @click="openTariff"
        >
          {{ tariffLabel(currentTariff) }}
        </button>
      </template>
    </AccountHeader>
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
    <main
      v-else
      id="main"
      class="onboarding-main mx-auto w-full max-w-[904px] md:px-8 md:pt-7 md:pb-8"
    >
      <OnboardingProgress
        class="onboarding-progress"
        :status="loading ? null : progressStatus"
        :current="step ?? null"
        :available="availableSteps"
        :disabled="loading || (managedRoute && !facts) || pending"
        @select="selectStep"
      />
      <div ref="scrollHost" class="onboarding-content min-w-0 md:mt-[52px]">
        <OnboardingReadError v-if="failure" @retry="refresh" />
        <OnboardingStepSkeleton
          v-else-if="step && (loading || (managedRoute && !facts))"
          :step="step"
        />
        <UiAccessDenied
          v-else-if="denied"
          class="onboarding-access-denied"
          back-label="Вернуться в Radar"
          @back="router.push({ name: 'radar' })"
        />
        <RouterView v-else-if="route.name === 'onboarding'" />
        <div
          v-else
          class="onboarding-page"
          :inert="managedRoute && (pending || !facts)"
          :aria-busy="pending || undefined"
        >
          <RouterView :key="pageKey" />
        </div>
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
.onboarding-layout:not(.account-layout) {
  --onboarding-gradient-angle: 106.073deg;

  background-image:
    var(--onboarding-glow),
    linear-gradient(var(--onboarding-gradient-angle), #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  background-size: 100% 100dvh;
  background-repeat: no-repeat;
}
.account-layout {
  background-image:
    var(--account-glow-mobile),
    linear-gradient(97.73deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  background-size: 100% 100%;
  background-repeat: no-repeat;
}
@media (min-width: 768px) {
  .onboarding-layout:not(.account-layout) {
    --onboarding-gradient-angle: 113.535deg;
  }
  .account-layout {
    background-image:
      var(--account-glow-tablet),
      linear-gradient(112.46deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  }
}
@media (min-width: 1024px) {
  .onboarding-layout:not(.account-layout) {
    --onboarding-gradient-angle: 129.223deg;
  }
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
  .onboarding-main {
    padding-bottom: 39px;
  }
  .onboarding-layout:not(.account-layout),
  .onboarding-main,
  .onboarding-content,
  .onboarding-page,
  .onboarding-content :deep(> [data-testid='onboarding-step-skeleton']),
  .onboarding-page :deep(> div) {
    display: flex;
    flex: 1;
    flex-direction: column;
  }
  .onboarding-content :deep(.onboarding-actions) {
    margin-top: auto;
    padding-top: 36px;
  }
}
@media (max-width: 767px) {
  .onboarding-layout:not(.account-layout) {
    display: flex;
    height: var(--onboarding-viewport-height, 100dvh);
    min-height: 0;
    flex-direction: column;
    overflow: clip;
  }
  .onboarding-main {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
  }
  .onboarding-progress {
    flex: none;
    margin: 0 16px 18px;
    z-index: 11;
  }
  .onboarding-content {
    min-height: 0;
    flex: 1;
    overflow: auto;
    overscroll-behavior-y: contain;
    scroll-padding-block: 8px calc(var(--onboarding-actions-height) + 8px);
    padding: 0 16px calc(var(--onboarding-actions-height) + 8px);
  }
  .onboarding-layout:not(.account-layout) :deep(.account-header) {
    flex: none;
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
    bottom: var(--onboarding-keyboard-inset);
    z-index: 10;
    margin: 0;
    padding: 16px 16px max(18px, env(safe-area-inset-bottom));
    border-top: 1px solid var(--color-line);
    background: var(--color-paper);
  }
  .onboarding-content :deep(.onboarding-actions .ui-button),
  .onboarding-content :deep(.onboarding-actions .h-input),
  .onboarding-access-denied :deep(.ui-button) {
    height: auto;
    min-height: 40px;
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
  .onboarding-main {
    padding-top: 16px;
  }
  .onboarding-layout:not(.account-layout) :deep(.account-header) {
    min-height: 72px;
  }
  .onboarding-plan-location .onboarding-content {
    margin-top: 32px;
  }
}
</style>
