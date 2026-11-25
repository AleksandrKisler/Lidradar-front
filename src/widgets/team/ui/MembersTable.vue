<script setup lang="ts">
import { computed, ref } from 'vue'
import { roleLabel } from '@/entities/session'
import {
  memberActionAvailability,
  teamDate,
  memberStatusLabel,
  type Member,
  type TeamRole,
} from '@/entities/team'
import { MemberActions } from '@/features/team/manage-member'
import activeCheck from './assets/team-member-active.svg?no-inline'
const props = defineProps<{
  tenantId: string
  members: Member[]
  allMembers?: Member[]
  currentUserId: string
  timeZone: string
}>()
const emit = defineEmits<{
  roleChanged: [member: Member, role: TeamRole, self: boolean]
  revoked: [member: Member, self: boolean]
}>()
// A concurrent revoke may move the target to another section while its command is
// settling. Keep that mounted editor until the user closes it; rows disappear after close.
const openTargets = ref(new Map<string, Member>())
function trackDialog(member: Member, open: boolean) {
  if (open) openTargets.value.set(member.userId, member)
  else openTargets.value.delete(member.userId)
}
const rows = computed(() => {
  const retained = [...openTargets.value.values()]
    .filter((target) => !props.members.some((member) => member.userId === target.userId))
    .map((target) => props.allMembers?.find((member) => member.userId === target.userId) ?? target)
  const all = [...props.members, ...retained]
  // Owners remain first; preserve API order inside each group (including historical rows).
  return [
    ...all.filter((member) => member.status === 'ACTIVE' && member.role === 'OWNER'),
    ...all.filter((member) => member.status !== 'ACTIVE' || member.role !== 'OWNER'),
  ]
})
const lastOwner = computed(() =>
  rows.value.find(
    (member) => memberActionAvailability(member, props.allMembers ?? props.members).reason,
  ),
)
const emailParts = (email: string) => email.match(/[^@._-]+[@._-]?|[@._-]/g) ?? [email]
</script>
<template>
  <ul class="divide-y divide-line text-[15px] leading-[22px]" aria-label="Участники компании">
    <li v-for="member in rows" :key="member.membershipId" class="py-2.5 first:pt-0 last:pb-0">
      <div
        class="grid min-w-0 items-center gap-x-3 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(170px,28%)] lg:grid-cols-[minmax(0,1fr)_minmax(170px,26%)_minmax(145px,20%)]"
      >
        <div class="min-w-0 [overflow-wrap:anywhere]">
          <p class="text-base font-semibold text-ink">
            {{ member.displayName }}<span v-if="member.userId === currentUserId"> · Вы</span>
          </p>
          <p
            class="mt-0.5 text-[#495b72] lg:text-ink"
            :class="{ 'max-md:text-[14px]': member.status === 'ACTIVE' && member.email }"
          >
            <template v-if="member.email">
              <template v-for="(part, index) in emailParts(member.email)" :key="index"
                >{{ part }}<wbr
              /></template>
            </template>
            <span v-else data-testid="member-closed-account">Учётная запись закрыта</span
            ><template v-if="member.revokedAt">
              · Доступ отозван {{ teamDate(member.revokedAt, timeZone, !!member.email) }}
            </template>
          </p>
        </div>
        <div
          class="min-w-0 flex flex-wrap items-center gap-x-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
        >
          <span class="text-[#495b72] lg:text-ink">{{ roleLabel(member.role) }}</span>
          <span
            class="inline-flex items-center gap-1.5 font-semibold"
            :class="member.status === 'ACTIVE' ? 'text-success' : 'text-ink'"
          >
            <template v-if="member.status === 'ACTIVE'">
              <img :src="activeCheck" alt="" />Активен
            </template>
            <template v-else>
              {{ member.status === 'DISABLED' ? 'Отозван' : memberStatusLabel(member.status) }}
            </template>
          </span>
        </div>
        <div
          v-if="
            memberActionAvailability(member, allMembers ?? members).changeRole ||
            openTargets.has(member.userId)
          "
          class="md:col-start-2 lg:col-start-3 lg:row-start-1"
        >
          <MemberActions
            :tenant-id="tenantId"
            :member="member"
            :members="allMembers ?? members"
            :current-user-id="currentUserId"
            @dialog-changed="(open) => trackDialog(member, open)"
            @role-changed="(target, role, self) => emit('roleChanged', target, role, self)"
            @revoked="(target, self) => emit('revoked', target, self)"
          />
        </div>
      </div>
    </li>
  </ul>
  <p v-if="lastOwner" class="text-[15px] leading-[22px] text-[#495b72] lg:text-ink">
    {{
      lastOwner.userId === currentUserId
        ? 'Вы — единственный владелец. Чтобы изменить свой доступ, сначала назначьте ещё одного владельца.'
        : 'Последний владелец. Сначала назначьте ещё одного владельца.'
    }}
  </p>
</template>
