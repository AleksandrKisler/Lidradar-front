<script setup lang="ts">
import RadarShell from './RadarShell.vue'

defineProps<{
  workspaceBlocked?: boolean
  workspaceBusy?: boolean
  selectWorkspace?: ((tenantId: string) => Promise<boolean>) | undefined
}>()

const emit = defineEmits<{
  loggedOut: [result: { confirmed: boolean }]
  workspaceSwitched: [tenantId: string]
}>()
</script>

<template>
  <a
    href="#main"
    class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-field focus:bg-paper focus:px-4 focus:py-2 focus:text-ink"
  >
    К основному содержимому
  </a>
  <RadarShell
    :workspace-blocked="workspaceBlocked"
    :workspace-busy="workspaceBusy"
    :select-workspace="selectWorkspace"
    @logged-out="(result) => emit('loggedOut', result)"
    @workspace-switched="(id) => emit('workspaceSwitched', id)"
  >
    <slot />
    <template v-if="$slots.workspace" #workspace="workspace">
      <slot name="workspace" v-bind="workspace" />
    </template>
  </RadarShell>
</template>
