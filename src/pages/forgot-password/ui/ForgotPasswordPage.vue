<script setup lang="ts">
/**
 * Восстановление пароля (ADR 0058) по макету Access «Восстановление пароля» (Figma 462:5677 и состояния).
 * Письмо со ссылкой действует 60 минут; ответ страницы не зависит от того, есть ли такой адрес.
 */
import { UiCard } from '@/shared/ui'
import { AuthCardHeader, AuthLegalLinks, ForgotPasswordForm } from '@/features/auth-session'

defineProps<{
  /** Первичная загрузка сессии: каркас формы без динамики (Figma «Первичная загрузка»). */
  loading?: boolean
}>()
</script>

<template>
  <UiCard :padded="false" class="auth-card flex flex-col gap-6 p-[23px] md:p-[31px]">
    <AuthCardHeader
      eyebrow="Восстановление доступа"
      title="Восстановить пароль"
      description="Укажите почту. Если адрес зарегистрирован, мы отправим ссылку для нового пароля."
    />
    <ForgotPasswordForm :loading="loading" />
    <p
      class="flex h-[46px] items-center justify-center text-center text-[15px] leading-[22px] md:h-[63px] md:border-t md:border-line md:pt-4 text-secondary"
    >
      <span class="flex items-center justify-center gap-2"
        >Вспомнили пароль?
        <RouterLink
          :to="{ name: 'login' }"
          class="inline-flex min-h-[46px] items-center font-semibold text-link hover:underline"
          >Войти</RouterLink
        ></span
      >
    </p>
    <AuthLegalLinks />
  </UiCard>
</template>
