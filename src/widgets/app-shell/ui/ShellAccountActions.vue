<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { UiGlyph } from '@/shared/ui'
import { roleLabel, useSessionStore } from '@/entities/session'
import { LogoutButton } from '@/features/auth-session'

defineProps<{ accountTo: RouteLocationRaw; displayName: string; inMenu?: boolean }>()
const emit = defineEmits<{
  navigate: []
  loggedOut: [result: { confirmed: boolean }]
}>()

const session = useSessionStore()
const mobileRoleLabel = computed(() =>
  session.membership ? roleLabel(session.membership.role) : null,
)
</script>

<template>
  <div
    class="flex min-w-0 items-center text-[15px] leading-[22px] font-semibold"
    :class="inMenu ? 'justify-between gap-1 md:gap-2' : 'gap-5'"
  >
    <p
      class="max-w-64 min-w-0 truncate"
      :class="{ 'hidden md:block': inMenu }"
      :title="displayName"
    >
      {{ displayName }}
    </p>
    <p v-if="inMenu && mobileRoleLabel" class="min-w-0 truncate md:hidden">{{ mobileRoleLabel }}</p>
    <RouterLink
      :to="accountTo"
      class="flex h-11 min-w-[93px] shrink-0 items-center justify-center text-link hover:underline"
      @click="emit('navigate')"
      >Аккаунт&nbsp;→</RouterLink
    >
    <RouterLink
      to="/settings"
      class="flex size-11 shrink-0 items-center justify-center rounded-[18px] hover:bg-segment"
      aria-label="Настройки"
      title="Настройки"
      @click="emit('navigate')"
    >
      <UiGlyph name="cog" class="size-5" />
    </RouterLink>
    <span class="h-5 w-px shrink-0 bg-[#ccccd1]" aria-hidden="true" />
    <LogoutButton
      variant="plain"
      class="h-11! w-16! shrink-0 px-0! text-[15px]! leading-[22px]! font-semibold text-ink!"
      @logged-out="(result) => emit('loggedOut', result)"
    />
  </div>
</template>
