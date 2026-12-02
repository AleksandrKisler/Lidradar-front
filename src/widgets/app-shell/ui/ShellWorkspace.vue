<script setup lang="ts">
import { WorkspaceSwitcher } from '@/features/select-workspace'
import { useSessionStore } from '@/entities/session'

defineProps<{ locationsLabel: string | null; inMenu?: boolean }>()
const emit = defineEmits<{ switched: [tenantId: string] }>()
const session = useSessionStore()
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3 border-t border-line pt-3">
    <WorkspaceSwitcher
      v-if="session.memberships.length > 1"
      variant="sidebar"
      @switched="(id) => emit('switched', id)"
    />
    <template v-else-if="session.membership">
      <p class="text-sm leading-[22px] font-semibold">Рабочее пространство</p>
      <p
        class="text-note font-semibold break-words"
        :class="inMenu ? 'flex min-h-10 items-center' : ''"
      >
        {{ session.membership.organizationName }}
      </p>
      <p v-if="locationsLabel" class="text-note font-semibold">{{ locationsLabel }}</p>
    </template>
  </div>
</template>
