<script setup lang="ts">
/**
 * Общая оболочка C Radar, диалогов, аналитики, интеграций и настроек
 * (Figma: desktop 27:2765 / 220:2548, sidebar 27:2766,
 * header 27:2809; tablet 630:6182 / 220:2755, app bar 1048:9337; phone 630:7204 / 220:2970,
 * app bar 1048:9359; меню 630:8277 / 630:8361).
 *
 * Desktop: облегчённая колонка 240 px с разделами и рабочим пространством внизу; шапка
 * содержимого — контекст слева, дата, имя, «Аккаунт →», настройки и «Выйти» справа.
 * Планшет и телефон: шапка приложения 72 / 64 px с меню, брендом, аккаунтом и настройками;
 * контекст и дата — отдельной строкой ниже. Выход и администрирование на узких экранах —
 * прежним путём через страницу аккаунта. Контекст рисует только оболочка: страницы его не
 * повторяют. Дата — в часовом поясе организации и только после её загрузки.
 */
import { computed, onScopeDispose, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { accountLocation, formatLongDateTime, sanitizeReturnPath } from '@/shared/lib'
import { useRealtimeState } from '@/shared/api'
import { UiDialog, UiGlyph, UiIcon } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import { useLocationsQuery } from '@/entities/location'
import { useConnectionsQuery } from '@/entities/integration'
import {
  AccountDeletionBanner,
  EmailVerificationBanner,
  LogoutButton,
} from '@/features/auth-session'
import { WorkspaceSwitcher } from '@/features/select-workspace'
import { accountInitials } from '../model/account'
import RadarNav from './RadarNav.vue'
import RealtimeBadge from './RealtimeBadge.vue'
import WorkspaceBrand from './WorkspaceBrand.vue'
import { isSectionCurrent, usesSettingsV2Shell, usesV2Shell } from '../model/navigation'

const emit = defineEmits<{
  loggedOut: [result: { confirmed: boolean }]
  workspaceSwitched: [tenantId: string]
}>()

const session = useSessionStore()
const route = useRoute()
const accountTo = computed(() =>
  accountLocation(route, { userId: session.user?.id ?? null, tenantId: session.tenantId }),
)
const menuOpen = ref(false)
const analytics = computed(() => route.name === 'analytics')
const v2Shell = computed(() => usesV2Shell(route.name))
const settingsV2 = computed(() => usesSettingsV2Shell(route.name))
const integrations = computed(() => route.name === 'integrations')
const tabletTopbar = computed(
  () =>
    settingsV2.value ||
    ['integrations', 'conversations', 'conversation'].includes(String(route.name)),
)
const riskConversation = computed(() => {
  const path = sanitizeReturnPath(route.query.riskReturn)
  return route.name === 'conversation' && !!path && /^\/risks\/[0-9a-f-]{36}(?:[?#]|$)/i.test(path)
})
const integrationSnapshot = useConnectionsQuery(() =>
  integrations.value && session.can('integration.manage') ? session.tenantId : null,
)

const settingsCurrent = computed(() => isSectionCurrent('/settings', false, route.name))
const locationContext = computed(() =>
  ['radar', 'risk', 'conversations', 'conversation'].includes(String(route.name)),
)
const radarContext = computed(() => ['radar', 'risk'].includes(String(route.name)))
const settingsContextAllowed = computed(
  () => settingsV2.value && (!route.meta.permission || session.can(route.meta.permission)),
)
const organization = useOrganizationQuery(() =>
  !settingsCurrent.value || settingsContextAllowed.value ? session.tenantId : null,
)
const locations = useLocationsQuery(() => session.tenantId)

const organizationName = computed(
  () =>
    (settingsV2.value ? organization.data.value?.name : undefined) ??
    session.membership?.organizationName ??
    '',
)
const displayName = computed(() => session.user?.displayName ?? '')
const initials = computed(() => accountInitials(displayName.value))
/** Точка из фильтра ленты; в остальных случаях — «Все точки», как в макетах. */
const locationLabel = computed(() => {
  const id = route.query.locationId
  return (
    (typeof id === 'string' && locations.data.value?.find((item) => item.id === id)?.name) ||
    'Все точки'
  )
})
const contextSuffix = computed(() =>
  settingsV2.value
    ? 'Все точки'
    : settingsCurrent.value
      ? 'Настройки'
      : locationContext.value || analytics.value || integrations.value
        ? locationLabel.value
        : null,
)
const realtime = useRealtimeState()
// Preserve the former header's visible loss-of-updates warning on the newly moved modules.
// Radar already exposes the same state through its refresh control.
const transportWarning = computed<boolean>(
  (previous) =>
    realtime.value === 'offline' ||
    realtime.value === 'backoff' ||
    (realtime.value === 'connecting' && previous === true),
)

const now = ref(new Date())
const timer = setInterval(() => {
  now.value = new Date()
}, 60_000)
onScopeDispose(() => clearInterval(timer))
const timeZone = computed(() => organization.data.value?.defaultTimezone ?? null)
const dateLabel = computed(() =>
  integrations.value &&
  session.can('integration.manage') &&
  integrationSnapshot.data.value === undefined
    ? integrationSnapshot.isError.value
      ? 'Данные не получены'
      : 'Загружаем…'
    : (!settingsCurrent.value || settingsContextAllowed.value) && timeZone.value
      ? formatLongDateTime(now.value, timeZone.value)
      : null,
)

function onSwitched(tenantId: string): void {
  menuOpen.value = false
  emit('workspaceSwitched', tenantId)
}
</script>

<template>
  <div
    :class="[
      v2Shell ? 'vnext analytics-shell' : '',
      v2Shell && !analytics ? 'package-shell' : '',
      integrations ? 'integrations-shell' : '',
      tabletTopbar ? 'topbar-shell' : '',
      settingsV2 ? 'settings-shell' : '',
      radarContext ? 'radar-context-shell' : '',
      route.name === 'radar' ? 'radar-feed-shell' : '',
      route.name === 'risk' ? 'risk-detail-shell' : '',
    ]"
    class="min-h-dvh lg:grid lg:grid-cols-[var(--spacing-sidebar)_minmax(0,1fr)]"
  >
    <!-- Правое поле 23 px + рамка 1 px: содержимое 192 px, как в Figma 27:2766. -->
    <aside
      :style="analytics ? { justifyContent: 'flex-start' } : undefined"
      class="hidden border-r border-hairline bg-panel lg:sticky lg:top-0 lg:flex lg:h-dvh lg:self-start lg:flex-col lg:justify-between lg:gap-6 lg:overflow-y-auto lg:py-6 lg:pr-[23px] lg:pl-6"
    >
      <div class="flex flex-col gap-6">
        <WorkspaceBrand class="h-8 gap-2 text-xl leading-7" />
        <RadarNav />
      </div>
      <div :class="v2Shell ? 'analytics-workspace' : ''" class="flex flex-col gap-3">
        <span class="h-px bg-line" aria-hidden="true" />
        <WorkspaceSwitcher variant="sidebar" @switched="onSwitched" />
      </div>
    </aside>

    <div class="flex min-w-0 flex-col">
      <header
        v-if="!v2Shell || analytics"
        class="flex h-16 items-center justify-between gap-2 border-b border-line px-4 md:h-[72px] md:gap-4 md:px-8 lg:hidden"
      >
        <div class="flex min-w-0 items-center gap-2">
          <button
            type="button"
            class="flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-segment"
            aria-label="Меню"
            aria-haspopup="dialog"
            @click="menuOpen = true"
          >
            <UiIcon name="menu" class="size-6" />
          </button>
          <WorkspaceBrand class="h-8 gap-2 text-xl leading-7" />
        </div>
        <div class="flex shrink-0 items-center gap-2 md:gap-4">
          <p
            class="hidden max-w-64 truncate text-sm leading-5 font-medium text-ink md:block"
            :title="displayName"
          >
            {{ displayName }}
          </p>
          <RouterLink
            :to="accountTo"
            class="hidden h-11 min-w-[93px] items-center justify-center text-sm leading-5 text-link hover:underline md:flex"
            >Аккаунт&nbsp;→</RouterLink
          >
          <RouterLink
            :to="accountTo"
            class="flex size-11 items-center justify-center rounded-full border border-line bg-paper text-base leading-5 text-brand hover:bg-brand-pale md:hidden"
            :aria-label="displayName ? `Аккаунт, ${displayName}` : 'Аккаунт'"
            :title="displayName || undefined"
          >
            <span aria-hidden="true">{{ initials }}</span>
          </RouterLink>
          <RouterLink
            to="/settings"
            class="flex size-11 items-center justify-center text-ink hover:bg-segment"
            :class="settingsCurrent ? 'rounded-lg bg-nav-selected' : 'rounded-full'"
            :aria-current="settingsCurrent ? 'page' : undefined"
            aria-label="Настройки"
            title="Настройки"
          >
            <UiGlyph name="cog" class="size-5" />
          </RouterLink>
        </div>
      </header>
      <header v-else class="package-appbar">
        <WorkspaceBrand class="gap-2.5 text-[23px] leading-[30px]" />
        <button
          type="button"
          class="flex size-11 items-center justify-center rounded-full hover:bg-segment"
          aria-label="Меню"
          aria-haspopup="dialog"
          @click="menuOpen = true"
        >
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
            <path d="M11 15h22M11 22h22M11 29h22" stroke="currentColor" stroke-width="2" />
          </svg>
        </button>
      </header>
      <EmailVerificationBanner />
      <AccountDeletionBanner />
      <main
        id="main"
        :class="v2Shell ? 'gap-6 pt-6 lg:pt-8' : 'gap-4 pt-4 lg:py-8'"
        class="flex flex-1 flex-col px-4 pb-6 md:gap-6 md:px-8 md:py-6 lg:px-10"
      >
        <header
          v-if="settingsV2"
          data-testid="settings-shell-context"
          class="hidden min-h-11 flex-wrap items-center justify-between gap-x-5 gap-y-1 text-[13px] leading-[19px] font-semibold md:flex lg:text-[15px] lg:leading-[22px]"
        >
          <p class="min-w-0 break-words">
            {{ organizationName }}&nbsp; / &nbsp;{{ contextSuffix }}
          </p>
          <div
            class="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-2.5 gap-y-1 lg:gap-x-5"
          >
            <p v-if="dateLabel">{{ dateLabel }}</p>
            <span v-if="dateLabel" class="h-7 w-px bg-[#dedee3]" aria-hidden="true" />
            <p class="max-w-64 break-words md:max-lg:text-sm">{{ displayName }}</p>
            <RouterLink
              to="/settings"
              class="flex size-11 items-center justify-center rounded-[18px] hover:bg-segment lg:bg-[#edf4ff] lg:text-brand"
              aria-label="Настройки"
              aria-current="page"
              title="Настройки"
            >
              <UiGlyph name="cog" class="size-5" />
            </RouterLink>
            <span class="h-5 w-px bg-[#ccccd1]" aria-hidden="true" />
            <LogoutButton
              variant="plain"
              class="h-11! w-16! px-0! text-[15px]! leading-[22px]! font-semibold text-ink!"
              @logged-out="(result) => emit('loggedOut', result)"
            />
          </div>
        </header>
        <div
          v-else
          :class="[
            riskConversation ? 'package-context--from-risk' : '',
            integrations ? 'package-context--integrations' : '',
          ]"
          class="package-context flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs leading-[18px] text-muted md:gap-x-4 lg:min-h-11 lg:gap-x-5 lg:gap-y-2"
        >
          <p class="min-w-0 break-words">
            <!-- Один разделитель в тексте; шире на desktop (двойные пробелы в Figma 27:2810). -->
            {{ organizationName
            }}<template v-if="contextSuffix"
              >&nbsp;<span class="lg:mx-1">/</span> {{ contextSuffix }}</template
            >
          </p>
          <div class="ml-auto flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
            <p v-if="dateLabel" :class="analytics || integrations ? 'hidden md:block' : ''">
              {{ dateLabel }}
            </p>
            <div class="hidden items-center gap-5 lg:flex">
              <span v-if="dateLabel" class="h-7 w-px bg-line" aria-hidden="true" />
              <p
                class="max-w-64 truncate text-sm leading-5 font-medium text-ink"
                :title="displayName"
              >
                {{ displayName }}
              </p>
              <RouterLink
                :to="accountTo"
                class="flex h-11 min-w-[93px] items-center justify-center text-sm leading-5 text-link hover:underline"
                >Аккаунт&nbsp;→</RouterLink
              >
              <RouterLink
                to="/settings"
                class="flex size-11 items-center justify-center text-ink hover:bg-segment"
                :class="settingsCurrent ? 'rounded-lg bg-nav-selected' : 'rounded-full'"
                :aria-current="settingsCurrent ? 'page' : undefined"
                aria-label="Настройки"
                title="Настройки"
              >
                <UiGlyph name="cog" class="size-5" />
              </RouterLink>
              <span class="h-5 w-px bg-[#ccccd1]" aria-hidden="true" />
              <LogoutButton
                variant="plain"
                class="h-11! w-16! px-0! text-[#4d5159]! hover:text-ink!"
                @logged-out="(result) => emit('loggedOut', result)"
              />
            </div>
          </div>
        </div>
        <div v-if="!radarContext && transportWarning">
          <RealtimeBadge :warning="transportWarning" />
        </div>
        <slot />
        <footer
          v-if="v2Shell && !analytics"
          class="package-profile"
          :class="integrations || settingsV2 ? 'package-profile--white' : ''"
        >
          <div
            v-if="integrations || settingsV2"
            class="flex min-w-0 flex-col gap-[3px] text-[13px] leading-[19px] font-semibold"
          >
            <p class="min-w-0 break-words">
              {{ organizationName }}&nbsp; / &nbsp;{{ contextSuffix }}
            </p>
            <p v-if="dateLabel" class="min-w-0 break-words">{{ dateLabel }}</p>
          </div>
          <p
            class="min-w-0 break-words font-semibold"
            :class="integrations || settingsV2 ? 'text-[15px] leading-[22px]' : ''"
          >
            {{ displayName }}
          </p>
          <div
            class="flex flex-wrap items-center gap-4"
            :class="
              integrations || settingsV2 ? 'gap-2! text-[15px] leading-[22px] font-semibold' : ''
            "
          >
            <RouterLink
              v-if="!settingsV2"
              :to="accountTo"
              class="flex min-h-11 items-center text-link hover:underline"
              :class="integrations ? 'min-w-[93px] justify-center' : ''"
              >Аккаунт →</RouterLink
            >
            <RouterLink
              to="/settings"
              class="flex size-11 items-center justify-center rounded-full hover:bg-segment"
              :aria-current="settingsCurrent ? 'page' : undefined"
              aria-label="Настройки"
              title="Настройки"
              ><UiGlyph name="cog" class="size-5"
            /></RouterLink>
            <LogoutButton
              variant="plain"
              :class="integrations || settingsV2 ? 'h-11! w-16! px-0! font-semibold' : ''"
              @logged-out="(result) => emit('loggedOut', result)"
            />
          </div>
        </footer>
      </main>
    </div>
  </div>

  <UiDialog v-model:open="menuOpen" :vnext="v2Shell" title="Меню" size="drawer">
    <template #header>
      <WorkspaceBrand class="h-8 gap-2 text-xl leading-7" />
    </template>
    <div class="flex min-h-full flex-col justify-between gap-6 bg-panel px-4 pt-4 pb-6">
      <RadarNav size="drawer" @navigate="menuOpen = false" />
      <WorkspaceSwitcher variant="card" @switched="onSwitched" />
    </div>
  </UiDialog>
</template>

<style scoped>
.analytics-shell {
  --lr-shell-art: url('./assets/vnext/background-runtime.svg?no-inline');
}
.package-shell {
  --color-muted: #556176;
}
.package-appbar,
.package-profile {
  display: none;
}

@media (min-width: 768px) {
  .analytics-shell {
    display: grid;
    grid-template-columns: 224px minmax(0, 1fr);
    gap: 20px;
    padding: 20px;
    border: 1px solid white;
    border-radius: 32px;
    background:
      var(--lr-shell-art) center top / 2240px 2110px no-repeat,
      linear-gradient(120deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
    box-shadow: 0 16px 48px rgba(60, 88, 125, 0.12);
  }
  .package-shell.integrations-shell {
    background:
      url('./assets/vnext/d3-desktop-background.svg?no-inline') left top / 100% 100% no-repeat,
      linear-gradient(131.920105144deg, #f6f9fe 7.2464%, #eef2fa 47.101%, #f6f5fc 79.71%);
    background-origin: border-box;
  }
  .analytics-shell > aside {
    display: flex;
    flex-direction: column;
    gap: 24px;
    min-width: 0;
    position: sticky;
    top: 21px;
    height: calc(100dvh - 42px);
    min-height: 0;
    align-self: start;
    overflow-y: auto;
    padding: 24px;
    border: 1px solid rgba(255, 255, 255, 0.95);
    border-radius: 28px;
    background: rgba(255, 255, 255, 0.48);
    box-shadow: 0 8px 12px rgba(60, 88, 125, 0.1);
    justify-content: space-between !important;
  }
  .analytics-shell > aside > div:first-child {
    gap: 48px;
  }
  .analytics-shell > aside > div:first-child > p {
    gap: 12px;
    font-size: 20px;
    line-height: 26px;
  }
  .analytics-shell .analytics-workspace > span {
    display: none;
  }
  .integrations-shell .analytics-workspace > span {
    display: block;
    width: 176px;
  }
  .integrations-shell .analytics-workspace :deep(> div),
  .integrations-shell .analytics-workspace :deep(> div > div:first-child) {
    gap: 12px;
  }
  .integrations-shell .analytics-workspace :deep(> div > div:last-child p) {
    font-size: 14px;
    font-weight: 600;
  }
  .integrations-shell .analytics-workspace :deep(p) {
    padding-top: 0;
  }
  .analytics-workspace :deep(> div) {
    gap: 8px;
  }
  .analytics-workspace :deep(> div > div:last-child) {
    order: -1;
  }
  .analytics-workspace :deep(> div > div:first-child) {
    flex-direction: column;
    gap: 8px;
  }
  .analytics-workspace :deep(p) {
    font-size: 15px;
    line-height: 22px;
  }
  .analytics-workspace :deep(> div > div:first-child p) {
    font-weight: 600;
  }
  .analytics-shell > div > header {
    display: none;
  }
  .analytics-shell main {
    padding: 20px 24px;
    gap: 24px;
  }
  .analytics-shell main > div:first-child {
    min-height: 44px;
    font-size: 15px;
    line-height: 22px;
    font-weight: 600;
  }
  .analytics-shell main > div:first-child :deep(p),
  .analytics-shell main > div:first-child :deep(a) {
    font-size: 15px;
    line-height: 22px;
    font-weight: 600;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .package-shell.integrations-shell {
    padding: 20px;
    border: 0;
    border-radius: 0;
    background:
      url('./assets/vnext/d3-tablet-background.svg?no-inline') left top / 100% 100% no-repeat,
      #f5f5f7;
    box-shadow: none;
  }
  .analytics-shell main > div:first-child {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .analytics-shell main > div:first-child > p {
    order: 2;
  }
  .analytics-shell main > div:first-child > div {
    order: 1;
    margin-left: 0;
    justify-content: flex-start;
  }
  .analytics-shell main > div:first-child > div > p {
    display: none;
  }
  .analytics-shell main > div:first-child > div > div {
    display: flex;
    gap: 8px;
  }
  .analytics-shell main > div:first-child > div > div > span {
    display: none;
  }
}
</style>

<style scoped>
@media (max-width: 767px) {
  .package-shell .package-context--from-risk {
    display: none;
  }
  .package-shell {
    padding: 16px;
    border: 1px solid white;
    border-radius: 32px;
    background:
      var(--lr-shell-art) left top / 1440px 1000px no-repeat,
      linear-gradient(120deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  }
  .package-shell.integrations-shell {
    padding: 15px;
    background:
      url('./assets/vnext/d3-mobile-background.svg?no-inline') left top / 100% 100% no-repeat,
      #f5f5f7;
  }
  .package-shell.integrations-shell main {
    gap: 18px;
    padding-bottom: 30px;
  }
  .package-shell .package-context--integrations {
    display: none;
  }
  .package-shell .package-appbar {
    display: flex;
    height: 64px;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    border: 1px solid rgba(255, 255, 255, 0.95);
    border-radius: 24px;
    background: rgba(255, 255, 255, 0.48);
    box-shadow: 0 8px 24px #3c587d1a;
  }
  .package-shell main {
    padding: 16px 0 4px;
    gap: 16px;
  }
  .package-shell main > div:first-child {
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    font-size: 15px;
    line-height: 22px;
    font-weight: 600;
  }
  .package-shell main > div:first-child > div {
    margin-left: 0;
    font-size: 14px;
    line-height: 20px;
    font-weight: 500;
  }
  .package-shell .package-profile {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;
    border: 1px solid white;
    border-radius: 24px;
    background: rgba(255, 255, 255, 0.48);
  }
  .package-shell .package-profile--white {
    gap: 6px;
    border: 0;
    background: var(--color-paper);
    box-shadow: 0 4px 8px rgba(60, 88, 125, 0.05);
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .package-shell main > div:first-child > div > p {
    display: block;
  }
  .topbar-shell,
  :is(.radar-feed-shell, .risk-detail-shell) {
    display: block;
  }
  .topbar-shell > aside,
  :is(.radar-feed-shell, .risk-detail-shell) > aside {
    display: none;
  }
  .topbar-shell .package-appbar,
  :is(.radar-feed-shell, .risk-detail-shell) .package-appbar {
    display: flex;
    height: 64px;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    border: 1px solid white;
    border-radius: 24px;
    background: rgba(255, 255, 255, 0.48);
    box-shadow: 0 8px 24px #3c587d1a;
  }
  .topbar-shell main {
    padding: 8px 0 12px;
    gap: 6px;
  }
  .integrations-shell main {
    gap: 16px;
  }
  .topbar-shell main > div:first-child > p,
  .topbar-shell main > div:first-child > div {
    order: 0;
  }
  .topbar-shell main > div:first-child {
    flex-direction: row;
    align-items: center;
  }
  .topbar-shell main > div:first-child {
    flex-wrap: wrap;
    gap: 8px;
  }
  .topbar-shell main > div:first-child > div {
    margin-left: auto;
    gap: 10px;
  }
  .topbar-shell main > div:first-child > div > div {
    display: flex;
    gap: 10px;
  }
  .topbar-shell main > div:first-child > div > div > span {
    display: block;
  }
  .topbar-shell main > div:first-child :deep(p),
  .topbar-shell main > div:first-child :deep(a) {
    font-size: 13px;
    line-height: 19px;
  }
  .topbar-shell main > div:first-child > div > div > p {
    font-size: 14px;
    line-height: 20px;
  }
  .topbar-shell main > div:first-child > div > div > a,
  .topbar-shell main > div:first-child > div > div :deep(button) {
    font-size: 15px;
    line-height: 22px;
  }
}
</style>

<style scoped>
@media (min-width: 1024px) {
  .topbar-shell main {
    gap: 12px;
  }
}
</style>

<style scoped>
@media (min-width: 1024px) {
  .risk-detail-shell main {
    gap: 12px;
  }
  .package-shell.integrations-shell main {
    padding-top: 16px;
    gap: 16px;
    margin-right: -2px;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .radar-context-shell main {
    gap: 20px;
  }
  .radar-context-shell main > div:first-child {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: 44px auto;
    gap: 8px;
  }
  .radar-context-shell main > div:first-child > p {
    grid-row: 2;
    grid-column: 1;
    font-size: 15px;
    line-height: 22px;
  }
  .radar-context-shell main > div:first-child > div {
    display: contents;
  }
  .radar-context-shell main > div:first-child > div > p {
    grid-row: 2;
    grid-column: 2;
    align-self: center;
    font-size: 12px;
    font-weight: 400;
    line-height: 18px;
  }
  .radar-context-shell main > div:first-child > div > div {
    grid-row: 1;
    grid-column: 1 / -1;
    gap: 12px;
  }
  .radar-context-shell main > div:first-child > div > div > span:last-of-type {
    display: block;
  }
}
</style>

<style scoped>
.package-shell.settings-shell {
  background:
    url('./assets/vnext/settings-mobile-background.svg?no-inline') left top / 100% 100% no-repeat,
    #f5f5f7;
  background-origin: border-box;
}

@media (width < 768px) {
  .package-shell.settings-shell {
    padding: 15px;
  }
  .settings-shell main {
    padding-bottom: 16px;
  }
}

@media (768px <= width < 1024px) {
  .package-shell.settings-shell {
    padding: 16px 20px 20px;
    border: 0;
    border-radius: 0;
    background-image: url('./assets/vnext/settings-tablet-background.svg?no-inline');
    box-shadow: none;
  }
  .settings-shell main {
    gap: 20px;
    padding: 12px 0 0;
  }
}

@media (width >= 1024px) {
  .package-shell.settings-shell {
    background-image: url('./assets/vnext/settings-desktop-background.svg?no-inline');
    background-color: #f6f9fe;
  }
  .settings-shell main {
    gap: 20px;
    padding: 16px 22px 20px 24px;
  }
  .settings-shell .analytics-workspace > span {
    display: block;
  }
  .settings-shell .analytics-workspace :deep(> div > div:last-child p) {
    font-size: 14px;
    font-weight: 600;
  }
}
</style>

<style scoped>
@media (768px <= width < 1024px) {
  :is(.radar-feed-shell, .risk-detail-shell) {
    border: 0;
  }
  :is(.radar-feed-shell, .risk-detail-shell) main {
    padding: 28px 24px 12px;
  }
  .risk-detail-shell main {
    padding-bottom: 32px;
  }
  :is(.radar-feed-shell, .risk-detail-shell) main > .package-context:first-child {
    display: flex;
    flex-direction: row;
    min-height: 0;
    align-items: center;
  }
  :is(.radar-feed-shell, .risk-detail-shell) main > .package-context:first-child > p,
  :is(.radar-feed-shell, .risk-detail-shell) main > .package-context:first-child > div {
    order: 0;
  }
  :is(.radar-feed-shell, .risk-detail-shell) main > .package-context:first-child > div {
    display: flex;
    margin-left: auto;
  }
  :is(.radar-feed-shell, .risk-detail-shell) main > .package-context:first-child > div > div {
    display: none;
  }
}
</style>
