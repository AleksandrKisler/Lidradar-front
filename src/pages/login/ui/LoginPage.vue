<script setup lang="ts">
/**
 * Страница входа по макету «Вход». После успеха управление передаётся
 * общему boot-потоку: путь возврата принимается только внутренний.
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { sanitizeReturnPath } from '@/shared/lib'
import { UiAlert, UiButton, UiCard } from '@/shared/ui'
import { fetchOnboardingStatus } from '@/entities/organization'
import { useSessionStore } from '@/entities/session'
import { AuthLegalLinks, LoginForm } from '@/features/auth-session'

const props = defineProps<{
  /** Первичная загрузка сессии: статичные подписи на месте, динамика скрыта (Figma 464:9319). */
  loading?: boolean
}>()

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const expired = computed(() => session.signOutReason === 'expired')
const logoutUnconfirmed = computed(() => route.query.signout === 'unconfirmed')
// После сброса пароля (ADR 0058) сервер завершил все сессии: вход выполняется новым паролем.
const passwordReset = computed(() => route.query.reset === 'done')
// Пароль изменён, но состояние сессии в этом браузере узнать не удалось: сессия завершена локально.
const passwordResetLocal = computed(() => route.query.reset === 'local')

const routing = ref(false)
const routingFailed = ref(false)
async function onSuccess(): Promise<void> {
  if (routing.value) return
  routing.value = true
  routingFailed.value = false
  try {
    const redirect = sanitizeReturnPath(route.query.redirect)
    if (redirect) {
      await router.replace(redirect)
      return
    }
    const tenant = session.tenantId
    if (tenant && session.can('organization.manage')) {
      const status = await fetchOnboardingStatus(tenant)
      if (!status.complete) {
        await router.replace({ name: 'onboarding' })
        return
      }
    }
    await router.replace({ name: 'radar' })
  } catch {
    routingFailed.value = true
  } finally {
    routing.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <UiCard :padded="false" class="auth-card flex flex-col gap-6 p-[23px] md:p-[31px]">
      <div class="flex flex-col gap-1.5">
        <h1 class="text-[28px] leading-[34px] font-semibold text-ink">
          <span class="md:hidden">Вход в аккаунт</span
          ><span class="hidden md:inline">Вход в LidRadar</span>
        </h1>
        <p class="hidden text-base leading-[22px] text-ink md:block">С возвращением</p>
      </div>
      <UiAlert v-if="expired" tone="info" title="Сессия завершена">
        Срок сессии истёк или доступ был отозван. Войдите снова, чтобы продолжить.
      </UiAlert>
      <UiAlert v-if="passwordReset" tone="success" title="Пароль изменён">
        Войдите с новым паролем. На всех устройствах вы вышли из аккаунта.
      </UiAlert>
      <UiAlert v-if="passwordResetLocal" tone="success" title="Пароль изменён">
        Войдите с новым паролем. Не удалось проверить состояние сессии в этом браузере, поэтому мы
        завершили её здесь локально.
      </UiAlert>
      <UiAlert v-if="logoutUnconfirmed" tone="warning" title="Выход выполнен локально">
        Сервер не подтвердил завершение сессии. Если устройство общее, войдите и выйдите ещё раз при
        восстановлении связи.
      </UiAlert>
      <div v-if="props.loading" class="flex flex-col gap-4" role="status" aria-label="Загрузка">
        <div class="flex flex-col gap-2">
          <p class="text-base leading-5 font-medium text-ink">Электронная почта</p>
          <div class="h-[46px] rounded-field bg-line motion-safe:animate-pulse" />
        </div>
        <div class="flex flex-col gap-2">
          <p class="text-base leading-5 font-medium text-ink">Пароль</p>
          <div class="h-[46px] rounded-field bg-line motion-safe:animate-pulse" />
          <p
            class="flex h-[46px] items-center justify-end text-[15px] leading-[22px] font-semibold text-link"
          >
            Забыли пароль?
          </p>
        </div>
        <div
          class="flex h-[46px] items-center justify-center rounded-button bg-panel text-field leading-[22px] font-semibold text-ink"
        >
          Войти
        </div>
      </div>
      <template v-else-if="routing || routingFailed">
        <p v-if="routing" role="status" class="text-base leading-[22px]">
          Проверяем рабочее пространство…
        </p>
        <template v-else>
          <UiAlert tone="danger" title="Не удалось проверить настройку">
            Вход выполнен. Проверьте подключение и повторите проверку рабочего пространства.
          </UiAlert>
          <UiButton block @click="onSuccess">Повторить проверку</UiButton>
        </template>
      </template>
      <LoginForm v-else @success="onSuccess" />
      <nav class="login-registration text-[15px] leading-[22px]" aria-label="Регистрация">
        <p class="hidden text-center md:block">Впервые в LidRadar?</p>
        <div class="login-registration-links">
          <div class="flex items-center justify-center gap-2">
            <span class="md:hidden">Нет аккаунта?</span>
            <RouterLink
              :to="{ name: 'register' }"
              class="flex min-h-[46px] items-center font-semibold text-link hover:underline"
              >Создать аккаунт</RouterLink
            >
          </div>
          <RouterLink
            :to="{ name: 'register', query: { flow: 'invite' } }"
            class="flex min-h-[46px] items-center justify-center font-semibold text-link hover:underline"
            >У меня есть приглашение</RouterLink
          >
        </div>
      </nav>
      <AuthLegalLinks />
    </UiCard>
    <p class="hidden text-center text-base leading-[22px] text-ink md:block">
      <span class="font-medium">Безопасный вход.</span> Данные организаций разделены. После входа
      доступны только ваши рабочие пространства.
    </p>
  </div>
</template>

<style scoped>
.login-registration-links {
  display: flex;
  flex-direction: column;
}
@media (min-width: 768px) {
  .login-registration {
    border-top: 1px solid var(--color-line);
    padding-top: 16px;
  }
  .login-registration-links {
    flex-direction: row;
    justify-content: center;
    gap: 24px;
  }
}
</style>
