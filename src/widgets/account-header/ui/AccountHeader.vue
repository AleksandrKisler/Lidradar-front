<script setup lang="ts">
/**
 * Шапка страниц без боковой панели («Рабочие пространства», «Принять приглашение», «Начало работы»):
 * бренд слева, справа имя, «Аккаунт» и «Выйти». `loading` — первая загрузка: сессия ещё неизвестна,
 * остаётся только бренд, а право администратора не запрашивается.
 */
import { computed, onScopeDispose, ref } from 'vue'
import { RouterLink, useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { UiIcon } from '@/shared/ui'
import { accountLocation, formatLongDateTime } from '@/shared/lib'
import { useSessionStore } from '@/entities/session'
import { useAdminMeQuery } from '@/entities/admin'
import { LogoutButton } from '@/features/auth-session'

import accountRadar from './assets/account-radar.svg?no-inline'
import accountCog from './assets/account-cog.svg?no-inline'

const props = defineProps<{
  loading?: boolean
  backTo?: RouteLocationRaw | undefined
  account?: boolean
  access?: boolean
  onboarding?: boolean
}>()

const session = useSessionStore()
const route = useRoute()
const accountTo = computed(() =>
  accountLocation(route, { userId: session.user?.id ?? null, tenantId: session.tenantId }),
)
const router = useRouter()
const now = ref(new Date())
const clock = setInterval(() => {
  if (props.account) now.value = new Date()
}, 60_000)
onScopeDispose(() => clearInterval(clock))
const dateLabel = computed(() =>
  formatLongDateTime(now.value, Intl.DateTimeFormat().resolvedOptions().timeZone),
)
const adminMe = useAdminMeQuery(() => !props.loading)
const isPlatformAdmin = computed(() => adminMe.data.value?.platformAdmin === true)

function onLoggedOut({ confirmed }: { confirmed: boolean }): void {
  void router.replace({ name: 'login', query: confirmed ? {} : { signout: 'unconfirmed' } })
}
</script>

<template>
  <header
    :class="{
      'account-header-back': backTo,
      'account-header-profile': account,
      'account-header-access': access,
    }"
    class="account-header flex min-h-20 items-center justify-between gap-4 px-4 py-3 md:px-8 lg:px-12"
  >
    <div class="account-header-brand flex shrink-0 items-center gap-3">
      <RouterLink
        v-if="backTo && !loading"
        :to="backTo"
        class="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-control text-ink md:hidden"
        aria-label="Назад"
      >
        <UiIcon name="arrow-back" class="size-5" />
      </RouterLink>
      <p
        class="account-brand flex shrink-0 items-center gap-2.5 text-xl leading-7 font-semibold text-ink"
        :class="account ? 'gap-3!' : undefined"
      >
        <span v-if="account || access || onboarding" class="grid size-7 place-items-center">
          <img :src="accountRadar" alt="" />
        </span>
        <UiIcon v-else name="radar" class="size-7" />LidRadar
      </p>
    </div>
    <div
      v-if="!loading"
      class="account-header-nav flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-1 text-sm leading-5 md:gap-6"
    >
      <RouterLink
        v-if="isPlatformAdmin"
        :to="{ name: 'admin-overview' }"
        class="account-header-admin text-link hover:underline"
      >
        Администрирование
      </RouterLink>
      <p v-if="account" class="account-header-date font-semibold">{{ dateLabel }}</p>
      <span v-if="account" class="hidden h-7 w-px bg-line md:block" aria-hidden="true" />
      <p
        class="account-header-name w-full text-right break-words text-secondary md:w-auto md:max-w-64"
        :class="account ? 'font-semibold' : undefined"
        data-testid="account-display-name"
      >
        {{ session.user?.displayName }}
      </p>
      <slot name="onboarding-actions" />
      <RouterLink
        v-if="!account"
        :to="accountTo"
        class="text-link hover:underline"
        data-testid="account-link"
      >
        Аккаунт
      </RouterLink>
      <div
        :class="account ? 'account-header-actions flex items-center gap-2 md:gap-5' : 'contents'"
      >
        <RouterLink
          v-if="account"
          :to="{ name: session.hasTenant ? 'settings' : 'workspaces' }"
          class="grid size-11 place-items-center rounded-full text-ink hover:bg-panel"
          aria-label="Настройки"
          title="Настройки"
        >
          <img :src="accountCog" alt="" />
        </RouterLink>
        <span class="h-4 w-px bg-line" aria-hidden="true" />
        <LogoutButton
          variant="plain"
          size="sm"
          :class="[
            account ? 'h-11! w-16 font-semibold! text-ink!' : 'md:-ml-2.5',
            onboarding ? 'font-normal! text-secondary!' : '',
          ]"
          @logged-out="onLoggedOut"
        />
      </div>
    </div>
  </header>
</template>

<style scoped>
.account-header-access .account-header-nav {
  column-gap: 12px;
}
.account-header-access .account-header-brand {
  gap: 12px;
}
.account-header-access .account-header-brand :deep(img) {
  transform: scale(1.4);
}
.account-header-access [data-testid='account-link'],
.account-header-access .account-header-nav :deep(button) {
  display: inline-flex;
  min-height: 46px;
  align-items: center;
  justify-content: center;
  padding-inline: 8px;
  font-weight: 400;
}
@media (min-width: 768px) and (max-width: 1023px) {
  .account-header-access {
    min-height: 72px;
  }
}
@media (max-width: 767px) {
  .account-header-access {
    min-height: 66px;
    gap: 8px;
    padding: 10px 16px 0 24px;
  }
  .account-header-access .account-header-name {
    display: none;
  }
  .account-header-access .account-header-nav {
    column-gap: 2px;
  }
  .account-header-access .account-header-admin {
    flex-basis: 100%;
    text-align: right;
  }
  .account-header-access .account-header-nav :deep(button) {
    padding-inline: 8px;
  }
}

.account-header-profile .account-header-nav {
  column-gap: 20px;
  font-size: 15px;
  line-height: 22px;
}
.account-header-profile .account-header-brand :deep(img) {
  margin-inline: auto;
  transform: scale(1.4);
}
@media (min-width: 768px) and (max-width: 1023px) {
  .account-header-profile {
    min-height: 72px;
  }
}
@media (max-width: 767px) {
  .account-header-profile {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: 56px minmax(40px, auto);
    gap: 0 8px;
    padding-block: 0;
  }
  .account-header-profile .account-header-nav {
    display: contents;
  }
  .account-header-profile .account-header-actions {
    grid-column: 2;
    grid-row: 1;
    justify-self: end;
  }
  .account-header-profile .account-header-name,
  .account-header-profile .account-header-date {
    font-size: 14px;
  }
  .account-header-profile .account-header-name {
    grid-column: 1;
    grid-row: 2;
    text-align: left;
  }
  .account-header-profile .account-header-date {
    grid-column: 2;
    grid-row: 2;
    text-align: right;
  }
  .account-header-profile a[href^='/admin'] {
    grid-column: 1 / -1;
    grid-row: 3;
    justify-self: end;
    padding-block: 4px;
  }
}

@media (max-width: 359px) {
  .account-header-back {
    gap: 8px;
    padding-inline: 12px;
  }
  .account-header-back .account-brand {
    gap: 6px;
    font-size: 18px;
  }
  .account-header-back > div:last-child {
    gap: 8px;
  }
}
</style>
