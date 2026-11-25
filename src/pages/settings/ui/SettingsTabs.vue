<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { keepTabInside, useDialogReturnFocus } from '@/shared/ui'
import { useSessionStore, type Permission } from '@/entities/session'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const strip = ref<HTMLElement>()
const selector = ref<HTMLButtonElement>()
const menuOpen = ref(false)
const restoreFocus = useDialogReturnFocus(menuOpen, () => activeTab() ?? selector.value)
let pendingRoute: string | undefined
let tablet: MediaQueryList | undefined

const allTabs: { name: string; label: string; permission?: Permission }[] = [
  { name: 'settings-company', label: 'Компания и график', permission: 'organization.manage' },
  { name: 'settings-services', label: 'Услуги', permission: 'service.manage' },
  { name: 'settings-notifications', label: 'Уведомления' },
  { name: 'settings-team', label: 'Команда', permission: 'member.manage' },
  { name: 'settings-privacy', label: 'Данные' },
]
const tabs = computed(() => allTabs.filter((tab) => !tab.permission || session.can(tab.permission)))
const currentLabel = computed(() => tabs.value.find((tab) => tab.name === route.name)?.label)

function activeTab(): HTMLAnchorElement | undefined {
  return strip.value?.querySelector<HTMLAnchorElement>('[aria-current="page"]') ?? undefined
}

function showMenu(): void {
  selector.value?.focus()
  menuOpen.value = true
}

function closeOnTablet(event: MediaQueryListEvent): void {
  if (event.matches) menuOpen.value = false
}

onMounted(() => {
  tablet = window.matchMedia?.('(min-width: 768px)')
  tablet?.addEventListener('change', closeOnTablet)
})

onBeforeUnmount(() => tablet?.removeEventListener('change', closeOnTablet))

async function focusSection(name: string): Promise<void> {
  await nextTick()
  if (route.name === name) {
    document.querySelector<HTMLElement>('#main [data-settings-section-heading]')?.focus()
  }
}

function isPlainActivation(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  )
}

async function selectTab(event: MouseEvent, name: string): Promise<void> {
  if (!isPlainActivation(event)) return
  event.preventDefault()
  if (route.name === name) return
  await router.push({ name })
  await focusSection(name)
}

function selectFromMenu(event: MouseEvent, name: string): void {
  if (!isPlainActivation(event)) return
  event.preventDefault()
  pendingRoute = name
  menuOpen.value = false
}

async function onCloseFocus(event: Event): Promise<void> {
  restoreFocus(event)
  const name = pendingRoute
  pendingRoute = undefined
  if (!name || name === route.name) return
  // Дождаться снятия ловушки фокуса перед вызовом guard несохранённого графика.
  await nextTick()
  await router.push({ name })
  if (route.name === name) await focusSection(name)
  else if (selector.value?.getClientRects().length) selector.value.focus()
}

function moveFocus(event: KeyboardEvent): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !strip.value) return
  const links = [...strip.value.querySelectorAll('a')]
  const index = links.findIndex((link) => link === document.activeElement)
  if (index < 0) return
  event.preventDefault()
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? links.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + links.length) % links.length
  links[next]?.focus()
}
</script>

<template>
  <div class="min-w-0">
    <nav
      ref="strip"
      aria-label="Разделы настроек"
      class="hidden rounded-2xl bg-paper p-1.5 md:block lg:rounded-[18px]"
      @keydown="moveFocus"
    >
      <ul class="settings-tabs flex gap-1">
        <li v-for="tab in tabs" :key="tab.name" class="min-w-0 flex-1">
          <RouterLink v-slot="{ href, isExactActive }" :to="{ name: tab.name }" custom>
            <a
              :href="href"
              :aria-current="isExactActive ? 'page' : undefined"
              :class="[
                'flex min-h-11 items-center justify-center rounded-xl border px-2 text-center leading-[22px] text-ink break-words xl:px-3',
                isExactActive
                  ? 'border-brand text-[15px]'
                  : 'border-transparent text-base hover:bg-segment',
              ]"
              @click="selectTab($event, tab.name)"
            >
              {{ tab.label }}
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>

    <button
      id="settings-section"
      ref="selector"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="menuOpen"
      class="flex h-12 w-full items-center justify-between gap-2 rounded-xl border border-[#748298] bg-paper px-3 text-left text-[15px] leading-[22px] text-ink md:hidden"
      @click="showMenu"
    >
      <span class="sr-only">Раздел настроек: </span>
      <span class="min-w-0 flex-1 truncate">{{ currentLabel ?? 'Разделы настроек' }}</span>
      <span class="settings-chevron size-5 shrink-0" aria-hidden="true" />
    </button>

    <DialogRoot v-model:open="menuOpen">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-40 bg-black/20" />
        <DialogContent
          :aria-describedby="undefined"
          class="vnext fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[358px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[18px] bg-paper p-4 shadow-xl"
          @close-auto-focus="onCloseFocus"
          @keydown.capture="keepTabInside"
        >
          <header class="mb-1 flex items-center justify-between gap-2">
            <DialogTitle class="min-w-0 text-xl leading-[26px] font-semibold">
              Разделы настроек
            </DialogTitle>
            <DialogClose
              class="flex h-11 w-[78px] shrink-0 items-center justify-center rounded-xl text-[15px] leading-[22px] font-semibold text-link hover:bg-segment"
            >
              Закрыть
            </DialogClose>
          </header>
          <ul class="flex flex-col gap-1">
            <li v-for="tab in tabs" :key="tab.name">
              <RouterLink v-slot="{ href, isExactActive }" :to="{ name: tab.name }" custom>
                <a
                  :href="href"
                  :aria-current="isExactActive ? 'page' : undefined"
                  class="flex min-h-12 items-center rounded-xl px-2 text-base leading-[22px] hover:bg-segment"
                  @click="selectFromMenu($event, tab.name)"
                >
                  {{ tab.label }}
                </a>
              </RouterLink>
            </li>
          </ul>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </div>
</template>

<style scoped>
.settings-chevron {
  background: url('../../../shared/ui/assets/vnext/chevron.svg?no-inline') center no-repeat;
}

@media (768px <= width < 1024px) {
  .settings-tabs:has(> :nth-child(5)) {
    justify-content: space-between;
    gap: 0;
  }
  .settings-tabs:has(> :nth-child(5)) > li {
    flex: 0 1 130px;
  }
  .settings-tabs:has(> :nth-child(5)) > :first-child {
    flex-basis: 177px;
  }
  .settings-tabs:has(> :nth-child(5)) > :nth-child(3) {
    flex-basis: 155px;
  }
}
</style>
