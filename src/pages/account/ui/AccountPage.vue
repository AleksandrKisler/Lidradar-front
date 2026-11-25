<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { formatLongDateTime, parseInstant, workspacesLocation } from '@/shared/lib'
import { UiAlert, UiCard } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import {
  AccountDeletionCard,
  ChangePasswordForm,
  ExportAccountDataCard,
  ResendVerificationButton,
} from '@/features/auth-session'
import AccountTariffCard from './AccountTariffCard.vue'
import alertIcon from './assets/alert.svg?no-inline'
import arrowLight from './assets/arrow-light.svg?no-inline'
import eyeIcon from './assets/eye.svg?no-inline'
import downloadIcon from './assets/download.svg?no-inline'
import trashIcon from './assets/trash.svg?no-inline'

defineProps<{ backTo?: RouteLocationRaw }>()
const session = useSessionStore()
const verifiedDate = computed(() => {
  const date = parseInstant(session.user?.emailVerifiedAt)
  return date ? formatLongDateTime(date, 'UTC').replace(' · ', ' в ') : null
})
const membership = computed(() => (session.isAuthenticated ? session.membership : null))
</script>

<template>
  <div class="account-page relative mx-auto grid max-w-[840px] gap-4 md:gap-5">
    <div class="flex min-h-11 items-center gap-3 md:min-h-10">
      <RouterLink
        :to="backTo ?? workspacesLocation"
        aria-label="Назад"
        title="Назад"
        class="account-back grid size-10 shrink-0 place-items-center rounded-full bg-brand text-white hover:bg-brand-dark"
      >
        <img :src="arrowLight" alt="" class="rotate-180" />
      </RouterLink>
      <h1 class="text-[26px] leading-8 font-semibold md:text-[32px] md:leading-10">Аккаунт</h1>
    </div>

    <UiCard :padded="false" class="account-form grid gap-6 p-4 md:p-6 lg:p-8">
      <section class="account-row" aria-labelledby="account-profile-heading">
        <h2 id="account-profile-heading" class="account-heading">Профиль и почта</h2>
        <ResendVerificationButton account :enabled="!verifiedDate" variant="ghost">
          <template #feedback="{ outcome, limited, pending }">
            <div class="account-body grid min-w-0 gap-2 text-base leading-[22px]">
              <p class="font-semibold wrap-anywhere" data-testid="account-profile-name">
                {{ session.user?.displayName }}
              </p>
              <p class="wrap-anywhere" data-testid="account-email">{{ session.user?.email }}</p>
              <UiAlert
                v-if="verifiedDate"
                privacy-page
                tone="success"
                icon="check"
                title="Почта подтверждена"
              >
                Адрес подтверждён {{ verifiedDate }}.
              </UiAlert>
              <UiAlert v-else-if="limited" privacy-page tone="warning" title="Лимит отправки писем">
                <template #icon><span class="account-limit-icon" aria-hidden="true" /></template>
                Можно запросить до трёх писем в час.
              </UiAlert>
              <UiAlert
                v-else-if="outcome === 'sent'"
                privacy-page
                tone="info"
                title="Письмо отправлено"
              >
                Проверьте почту, включая папку «Спам». Подтверждение завершится по ссылке из письма.
              </UiAlert>
              <UiAlert
                v-else-if="outcome === 'unavailable'"
                privacy-page
                tone="warning"
                title="Отправка писем сейчас недоступна"
              >
                Попробуйте позже.
              </UiAlert>
              <UiAlert
                v-else-if="outcome === 'failed'"
                privacy-page
                tone="danger"
                title="Не удалось отправить письмо"
              >
                Попробуйте ещё раз позже.
              </UiAlert>
              <UiAlert
                v-else
                privacy-page
                tone="warning"
                title="Почта не подтверждена"
                text-class="account-unverified-title"
              >
                <template #icon><img :src="alertIcon" alt="" /></template>
                <template v-if="!pending" #default>
                  Подтвердите адрес по ссылке из письма, чтобы получать уведомления о безопасности
                  аккаунта.
                </template>
              </UiAlert>
            </div>
          </template>
        </ResendVerificationButton>
      </section>

      <ChangePasswordForm account>
        <template #action-icon>
          <span class="grid size-5 shrink-0 place-items-center"
            ><img :src="arrowLight" alt=""
          /></span>
        </template>
      </ChangePasswordForm>
      <ExportAccountDataCard account :eye-icon="eyeIcon">
        <template #action-icon><img :src="downloadIcon" alt="" /></template>
      </ExportAccountDataCard>
      <AccountDeletionCard account :eye-icon="eyeIcon">
        <template #action-icon>
          <span class="grid size-5 shrink-0 place-items-center"
            ><img :src="trashIcon" alt=""
          /></span>
        </template>
      </AccountDeletionCard>
    </UiCard>

    <AccountTariffCard
      v-if="membership"
      :key="membership.tenantId"
      :tenant-id="membership.tenantId"
      :organization-name="membership.organizationName"
    />
  </div>
</template>

<style scoped>
.account-page {
  --account-control: #748298;
  --account-muted: #556176;
  color: var(--color-ink);
  font-size: 15px;
  line-height: 22px;
}
.account-form > :deep(:not(:first-child)) {
  border-top: 1px solid var(--color-line);
  padding-top: 24px;
}
.account-page :deep(.account-row) {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.account-page :deep(.account-heading) {
  font-size: 22px;
  font-weight: 600;
  line-height: 28px;
}
.account-page :deep(.account-body) {
  min-width: 0;
}
.account-page :deep(.text-account-muted) {
  color: var(--account-muted);
}
.account-page :deep(.account-action) {
  justify-self: start;
  align-self: end;
}
.account-page :deep(.account-button),
.account-page :deep(.account-link-button) {
  display: inline-flex;
  min-height: 40px;
  max-width: 100%;
  height: auto;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 20px;
  padding: 6px 16px;
  text-align: center;
  white-space: normal;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.account-page :deep(.account-button.account-action.bg-transparent) {
  color: var(--color-link);
}
.account-page :deep(.account-button.account-resend-limited:disabled) {
  background-color: var(--color-panel);
  color: var(--color-ink);
  opacity: 1;
}
.account-limit-icon {
  display: block;
  width: 20px;
  height: 20px;
  background-color: var(--color-ink);
  mask: url('./assets/alert.svg') center no-repeat;
}
.account-page :deep(.account-button.bg-paper),
.account-page :deep(.account-link-button) {
  border: 1px solid var(--account-control);
  background: var(--color-paper);
}
.account-page :deep(.account-link-button:hover) {
  background: var(--color-canvas);
}
.account-page :deep(.account-button.bg-danger) {
  background: #9d293b;
}
.account-page :deep(.account-tariff) {
  background: #edf4ff;
}
.account-page :deep(.ui-alert) {
  border-radius: 16px;
  font-size: 15px;
}
.account-page :deep(.ui-alert > div) {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  column-gap: 8px;
  row-gap: 0;
}
.account-page :deep(.ui-alert > div > div) {
  display: contents;
}
.account-page :deep(.ui-alert-title) {
  color: var(--color-ink);
  font-weight: 600;
}
.account-page :deep(.account-unverified-title) {
  font-size: 18px;
}
.account-page :deep(.ui-alert-title + div) {
  grid-column: 1 / -1;
  margin-top: 8px;
}
.account-page :deep(.ui-alert .inline-flex img) {
  place-self: center;
}
.account-page :deep(.ui-input) {
  font-size: 15px;
}
.account-page :deep(.ui-input::placeholder) {
  color: var(--color-ink);
}
.account-page :deep(.ui-input + button[aria-pressed='false']::before) {
  content: '';
  width: 20px;
  height: 20px;
  background: url('./assets/eye.svg') center no-repeat;
}
.account-page :deep(.ui-input + button[aria-pressed='false'] > svg) {
  display: none;
}
@media (max-width: 767px) {
  .account-page :deep(.account-row .account-action) {
    order: 2;
  }
  .account-page :deep(.account-row > .account-feedback) {
    order: 3;
  }
}
@media (min-width: 768px) {
  .account-back {
    position: absolute;
    left: -48px;
    top: 79px;
  }
  .account-page :deep(.account-row) {
    grid-template-columns: minmax(0, 242fr) minmax(0, 406fr);
    column-gap: 24px;
    row-gap: 8px;
  }
  .account-page :deep(.account-heading) {
    grid-column: 1;
    grid-row: 1;
  }
  .account-page :deep(.account-action) {
    grid-column: 1;
    grid-row: 2;
  }
  .account-page :deep(.account-body) {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
  .account-page :deep(.account-feedback) {
    grid-column: 2;
  }
}
@media (min-width: 1024px) {
  .account-page :deep(.account-button.account-resend-limited:disabled) {
    width: 224px;
    min-height: 46px;
  }
  .account-back {
    left: -64px;
    top: 86px;
  }
  .account-page :deep(.account-row) {
    grid-template-columns: minmax(0, 264fr) minmax(0, 488fr);
  }
}
</style>
