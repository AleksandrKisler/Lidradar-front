export { default as CompanyPage } from './ui/CompanyPage.vue'
export { default as OnboardingReadError } from './ui/OnboardingReadError.vue'
export { default as OnboardingStepSkeleton } from './ui/OnboardingStepSkeleton.vue'
export { default as OnboardingResumePage } from './ui/OnboardingResumePage.vue'
export { default as LocationPage } from './ui/LocationPage.vue'
export { default as ServicesPage } from './ui/ServicesPage.vue'
export { default as ChannelPage } from './ui/ChannelPage.vue'
export { routeForStep } from './model/steps'
export { provideOnboardingState } from './model/state'

export { default as PlanPage } from './ui/PlanPage.vue'
export { default as onboardingBackground } from './ui/assets/onboarding-background.svg?no-inline'

export { default as TariffWaitingPage } from './ui/TariffWaitingPage.vue'

export {
  canVisitOnboardingStep,
  needsOnboardingTariff,
  nextOnboardingStep,
  provideOnboardingNavigation,
  useOnboardingNavigation,
  type OnboardingFacts,
  type OnboardingNavigationRequest,
} from './model/navigation'
export { provideOnboardingTariffAction, useOnboardingTariffAction } from './model/tariff-action'
