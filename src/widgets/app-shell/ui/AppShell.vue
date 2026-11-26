<script setup lang="ts">
import RadarShell from './RadarShell.vue'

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
    @logged-out="(result) => emit('loggedOut', result)"
    @workspace-switched="(id) => emit('workspaceSwitched', id)"
  >
    <slot />
  </RadarShell>
</template>
