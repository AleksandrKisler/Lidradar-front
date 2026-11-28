/**
 * Соответствие серверных шагов начала работы маршрутам приложения. Шаги
 * источника и необязательных личных уведомлений ведут на экран источника.
 */
import type { OnboardingStepKey } from '@/entities/organization'

const routes: Record<OnboardingStepKey, string> = {
  ORGANIZATION: 'onboarding-company',
  TARIFF: 'onboarding-plan',
  LOCATION: 'onboarding-location',
  SERVICES: 'onboarding-services',
  CHANNEL: 'onboarding-channel',
  TELEGRAM_LINK: 'onboarding-channel',
}

/** Имя маршрута шага; завершённая настройка (`null`) ведёт на итог. */
export function routeForStep(step: OnboardingStepKey | null): string {
  return step ? routes[step] : 'onboarding-channel'
}
