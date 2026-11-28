import { inject, onScopeDispose, provide, shallowRef, toValue } from 'vue'
import type { InjectionKey, MaybeRefOrGetter } from 'vue'

type TariffAction = { open: (invoker: HTMLElement) => void; enabled: () => boolean }
type Register = (action: TariffAction) => () => void
const actionKey: InjectionKey<Register> = Symbol('onboarding-tariff-action')

export function provideOnboardingTariffAction() {
  const action = shallowRef<TariffAction | null>(null)
  provide(actionKey, (value) => {
    action.value = value
    return () => {
      if (action.value === value) action.value = null
    }
  })
  return action
}

/** The step owns the dialog and its return focus. The shell owns the confirmed tariff label. */
export function useOnboardingTariffAction(
  open: (invoker: HTMLElement) => void,
  enabled: MaybeRefOrGetter<boolean> = true,
): void {
  const register = inject(actionKey, null)
  if (register) onScopeDispose(register({ open, enabled: () => toValue(enabled) }))
}
