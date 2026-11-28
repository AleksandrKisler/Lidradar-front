<script setup lang="ts">
/**
 * Layout для авторизованного пользователя без выбранной организации:
 * выбор пространства, приглашение и создание организации. Бокового меню нет —
 * данных организации ещё нет. Шапка — `AccountHeader`; `loading` — каркас первой
 * загрузки, когда сессия ещё неизвестна.
 */
import { AccountDeletionBanner } from '@/features/auth-session'
import { AccountHeader } from '@/widgets/account-header'
import { onboardingBackground } from '@/pages/onboarding'

defineProps<{ loading?: boolean }>()
</script>

<template>
  <div
    class="vnext access-shell min-h-dvh"
    :style="{ '--access-background': 'url(' + onboardingBackground + ')' }"
  >
    <AccountHeader access :loading="loading" />
    <AccountDeletionBanner v-if="!loading" />
    <main id="main" class="access-shell-main mx-auto w-[calc(100%-48px)] pb-10">
      <slot><RouterView /></slot>
    </main>
  </div>
</template>

<style scoped>
.access-shell {
  --color-secondary: #46546c;
  background: var(--color-paper);
}
.access-shell-main {
  padding-top: 34px;
}
.access-shell :deep(.access-intro) {
  align-items: stretch;
  gap: 8px;
  margin-bottom: 24px;
  text-align: left;
}
.access-shell :deep(.access-intro h1) {
  font-size: 28px;
  line-height: 34px;
}
.access-shell :deep(.access-intro p) {
  font-size: 16px;
  line-height: 22px;
  max-width: 100%;
}
@media (min-width: 768px) {
  .access-shell {
    background: var(--access-background) center top / 100% 100% no-repeat;
  }
  .access-shell-main {
    max-width: 640px;
    padding-top: 110px;
  }
  .access-shell :deep(.access-intro) {
    align-items: center;
    gap: 12px;
    margin-bottom: 28px;
    text-align: center;
  }
  .access-shell :deep(.access-intro h1) {
    font-size: 32px;
    line-height: 40px;
  }
}
@media (min-width: 1024px) {
  .access-shell-main {
    max-width: 664px;
    padding-top: 116px;
  }
}
</style>
