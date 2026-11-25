<script setup lang="ts">
import { computed } from 'vue'
import { roleLabel } from '@/entities/session'
import { invitationStatusLabel, teamDate, isTeamEventToday, type Invitation } from '@/entities/team'
import { RevokeInvitationButton } from '@/features/team/revoke-invitation'
const props = defineProps<{
  tenantId: string
  invitations: Invitation[]
  timeZone: string
  asOf?: number
}>()
const emit = defineEmits<{ revoked: [invitation: Invitation] }>()
const rows = computed(() =>
  [...props.invitations].sort(
    (left, right) =>
      Number(right.status === 'PENDING') - Number(left.status === 'PENDING') ||
      right.createdAt.localeCompare(left.createdAt),
  ),
)
function contact(invitation: Invitation) {
  const created = `Создано ${teamDate(invitation.createdAt, props.timeZone, false)}`
  switch (invitation.status) {
    case 'ACCEPTED':
      return `${created} · Принято ${teamDate(invitation.acceptedAt, props.timeZone)}`
    case 'REVOKED':
      return `${created} · Отозвано ${teamDate(invitation.revokedAt, props.timeZone)}`
    default:
      return `${created} · До ${teamDate(invitation.expiresAt, props.timeZone)}`
  }
}
function detail(invitation: Invitation) {
  if (invitation.status === 'PENDING')
    return 'Код доступен только при создании; восстановить его из списка нельзя.'
  if (invitation.status === 'EXPIRED') return 'Выпустите новое приглашение, если доступ ещё нужен.'
  if (invitation.status === 'REVOKED') return 'Код больше не даёт доступ.'
  return isTeamEventToday(invitation.acceptedAt, props.timeZone, props.asOf ?? Date.now())
    ? 'Код использован. Управляйте доступом в списке участников.'
    : 'Код использован.'
}
</script>
<template>
  <ul class="divide-y divide-line text-[15px] leading-[22px]" aria-label="Приглашения">
    <li v-for="invitation in rows" :key="invitation.id" class="py-2.5 first:pt-0 last:pb-0">
      <div
        class="grid min-w-0 items-center gap-x-3 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(170px,28%)] lg:grid-cols-[minmax(0,1fr)_minmax(170px,26%)_minmax(145px,20%)]"
      >
        <div class="min-w-0 [overflow-wrap:anywhere]">
          <p class="text-base font-semibold">{{ invitation.note || 'Приглашение в команду' }}</p>
          <p class="mt-0.5 text-[#495b72] lg:text-ink">{{ contact(invitation) }}</p>
        </div>
        <div
          class="min-w-0 flex flex-wrap items-center gap-x-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
        >
          <span class="text-[#495b72] lg:text-ink">{{ roleLabel(invitation.role) }}</span>
          <span
            class="font-semibold"
            :class="{ 'text-[#495b72]': invitation.status === 'PENDING' }"
          >
            {{ invitationStatusLabel(invitation.status) }}
          </span>
        </div>
        <div class="md:col-start-2 lg:col-start-3 lg:row-start-1">
          <RevokeInvitationButton
            :tenant-id="tenantId"
            :invitation="invitation"
            :time-zone="timeZone"
            @revoked="emit('revoked', $event)"
          />
        </div>
      </div>
      <p class="sr-only">{{ detail(invitation) }}</p>
    </li>
  </ul>
</template>
