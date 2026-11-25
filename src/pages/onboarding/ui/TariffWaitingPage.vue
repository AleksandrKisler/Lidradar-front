<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { UiAlert, UiButton, UiErrorState } from '@/shared/ui'
import { LogoutButton } from '@/features/auth-session'
import { useSessionStore } from '@/entities/session'
import { useOnboardingTariff } from '@/entities/organization'
const session = useSessionStore()
const router = useRouter()
const { current } = useOnboardingTariff(() => session.tenantId, { catalog: false })
const organizationName = computed(
  () =>
    session.memberships.find((item) => item.tenantId === session.tenantId)?.organizationName ??
    'Компания',
)
const checking = ref(false)
const error = ref<unknown>(null)
const contextChanged = ref(false)
async function verify() {
  if (checking.value) return
  const tenant = session.tenantId
  const actor = session.user?.id
  checking.value = true
  error.value = null
  try {
    await session.refresh()
    if (session.tenantId !== tenant || session.user?.id !== actor) {
      contextChanged.value = true
      return
    }
    const result = await current.refetch()
    if (session.tenantId !== tenant || session.user?.id !== actor) {
      contextChanged.value = true
      return
    }
    if (result.isError) throw result.error
    if (result.data && !result.data.required) await router.push({ name: 'radar' })
  } catch (cause) {
    error.value = cause
  } finally {
    checking.value = false
  }
}
</script>
<template>
  <main class="tariff-waiting vnext min-h-dvh bg-canvas px-4 py-8 md:px-8 md:pt-[62px]">
    <div class="mx-auto w-full max-w-[1168px]">
      <p class="mb-6 text-xl font-semibold">LidRadar · {{ organizationName }}</p>
      <section class="flex flex-col gap-5 rounded-[14px] border border-line bg-paper p-6 md:p-8">
        <h1 class="text-[28px] leading-tight font-semibold md:text-[38px]">
          Ожидаем решения владельца
        </h1>
        <p class="text-lg text-secondary">
          {{ organizationName }} · Менеджер · {{ session.user?.displayName }}
        </p>
        <p class="text-xl text-secondary">
          Чтобы продолжить, владелец должен завершить настройку компании.
        </p>
        <UiAlert v-if="contextChanged" tone="warning" title="Доступ к компании изменился"
          >Выберите рабочее пространство со своими правами.</UiAlert
        >
        <UiErrorState
          v-if="error || current.isError.value"
          :error="error ?? current.error.value"
          title="Не удалось проверить тариф"
          @retry="verify"
        />
        <div class="flex flex-wrap gap-3">
          <UiButton :loading="checking" :disabled="contextChanged" @click="verify"
            >Проверить снова</UiButton
          >
          <UiButton
            variant="secondary"
            class="border-[#748298]!"
            :disabled="checking"
            @click="router.push({ name: 'workspaces' })"
            >Сменить компанию</UiButton
          >
          <LogoutButton
            class="border-[#748298]!"
            variant="secondary"
            size="md"
            @logged-out="
              ({ confirmed }) =>
                router.replace({
                  name: 'login',
                  query: confirmed ? {} : { signout: 'unconfirmed' },
                })
            "
          />
        </div>
      </section>
    </div>
  </main>
</template>
