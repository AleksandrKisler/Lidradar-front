<script setup lang="ts">
import { useTemplateRef } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import type { RouteLocationRaw } from 'vue-router'
import { keepTabInside } from '@/shared/ui'
import menuCloseIcon from './assets/vnext/screen-menu-close.svg?no-inline'
import RadarNav from './RadarNav.vue'
import ShellAccountActions from './ShellAccountActions.vue'
import WorkspaceBrand from './WorkspaceBrand.vue'

defineProps<{
  accountTo: RouteLocationRaw
  displayName: string
  dateLabel: string | null
  returnFocus: () => HTMLElement | null
}>()

const emit = defineEmits<{ loggedOut: [result: { confirmed: boolean }] }>()
const open = defineModel<boolean>('open', { required: true })
const workspacePortal = useTemplateRef('workspacePortal')
let navigationClose = false

function keepMenuOpenForWorkspace(event: KeyboardEvent): void {
  const openWorkspace = document.activeElement?.closest('[data-shell-workspace-open]')
  if (openWorkspace) event.preventDefault()
}

function closeForNavigation(): void {
  navigationClose = true
  open.value = false
}

function onCloseAutoFocus(event: Event, returnFocus: () => HTMLElement | null): void {
  event.preventDefault()
  const trigger = navigationClose ? null : returnFocus()
  navigationClose = false
  const target = trigger?.getClientRects().length ? trigger : document.getElementById('main')
  target?.focus({ preventScroll: true })
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-canvas" />
      <DialogContent
        class="vnext analytics-shell shell-screen-menu fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain rounded-[32px] border border-white"
        :aria-describedby="undefined"
        @close-auto-focus="(event) => onCloseAutoFocus(event, returnFocus)"
        @keydown.capture="keepTabInside"
        @escape-key-down="keepMenuOpenForWorkspace"
      >
        <DialogTitle class="sr-only">Меню</DialogTitle>
        <div class="flex shrink-0 items-center justify-between gap-3 pl-px">
          <WorkspaceBrand class="gap-3 text-xl leading-[26px]" />
          <DialogClose
            class="-mr-px flex size-11 shrink-0 items-center justify-center rounded-full bg-paper hover:bg-segment"
            aria-label="Закрыть"
          >
            <img :src="menuCloseIcon" alt="" />
          </DialogClose>
        </div>
        <div class="shell-screen-menu-nav min-h-0 flex-1 overflow-y-auto">
          <RadarNav @navigate="closeForNavigation" />
        </div>
        <div ref="workspacePortal" class="relative flex shrink-0 flex-col gap-4">
          <slot name="workspace" :portal-target="workspacePortal" />
          <div class="flex min-h-11 items-center justify-between gap-2 border-t border-line pt-3">
            <p v-if="dateLabel" class="hidden flex-1 text-sm font-semibold md:block">
              {{ dateLabel }}
            </p>
            <span v-if="dateLabel" class="hidden h-7 w-px bg-line md:block" aria-hidden="true" />
            <ShellAccountActions
              :account-to="accountTo"
              :display-name="displayName"
              in-menu
              class="max-md:w-full"
              @navigate="closeForNavigation"
              @logged-out="(result) => emit('loggedOut', result)"
            />
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.shell-screen-menu {
  gap: 16px;
  padding: max(26px, env(safe-area-inset-top)) max(27px, env(safe-area-inset-right))
    max(24px, env(safe-area-inset-bottom)) max(27px, env(safe-area-inset-left));
  background: #fdfdfd;
}
.shell-screen-menu-nav {
  padding: 25px 1px 6px;
}
.shell-screen-menu-nav :deep(a[aria-current='page']) {
  background: #fcfcfd;
}
@media (height < 400px) {
  .shell-screen-menu-nav {
    flex: none;
  }
}
</style>
