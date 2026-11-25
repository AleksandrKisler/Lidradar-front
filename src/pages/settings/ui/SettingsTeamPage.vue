<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { tenantScope } from '@/shared/api'
import { plural } from '@/shared/lib'
import { UiButton, UiErrorState, UiSkeleton } from '@/shared/ui'
import { roleLabel, useSessionStore } from '@/entities/session'
import {
  getTariffQuota,
  useOrganizationQuery,
  useOnboardingTariff,
  tariffLabel,
} from '@/entities/organization'
import {
  useInvitationsQuery,
  useMembersQuery,
  type Member,
  type IssuedInvitation,
} from '@/entities/team'
import { InviteMemberDialog } from '@/features/team/invite-member'
import { InvitationsList, MembersTable } from '@/widgets/team'
import SettingsPageHead from './SettingsPageHead.vue'
import invitePlus from './assets/team-invite-plus.svg?no-inline'
const session = useSessionStore(),
  router = useRouter(),
  queryClient = useQueryClient()
const leaving = ref(false),
  inviteOpen = ref(false)
const notice = ref<{ title: string; message: string } | null>(null)
const membersTitle = ref<HTMLElement | null>(null)
const sessionError = ref<unknown>(null)
const selfContext = ref<{ tenantId: string | null; userId: string; key: string } | null>(null)
const refreshingSession = ref(false)
const allowed = computed(() => session.can('member.manage'))
const activeTenant = () => (!leaving.value && allowed.value ? session.tenantId : null)
const tenantId = computed(() => session.tenantId ?? '')
const currentUserId = computed(() => session.user?.id ?? '')
const context = computed(() => `${tenantId.value}:${currentUserId.value}`)
const organization = useOrganizationQuery(activeTenant)
const timeZone = computed(() => organization.data.value?.defaultTimezone ?? 'UTC')
const { current: tariff } = useOnboardingTariff(activeTenant, { catalog: false })
const members = useMembersQuery(activeTenant),
  invitations = useInvitationsQuery(activeTenant)
const initialFailure = computed(
  () =>
    !members.data.value &&
    !invitations.data.value &&
    members.isError.value &&
    invitations.isError.value,
)
const staleFailure = computed(
  () =>
    (members.isError.value && !!members.data.value) ||
    (invitations.isError.value && !!invitations.data.value),
)
const refreshLists = () => Promise.all([members.refetch(), invitations.refetch(), tariff.refetch()])
const active = computed(() =>
  (members.data.value ?? []).filter((member) => member.status !== 'DISABLED'),
)
const disabled = computed(() =>
  (members.data.value ?? []).filter((member) => member.status === 'DISABLED'),
)
const quota = computed(() =>
  getTariffQuota(tariff.data.value, 'seats', {
    reading: tariff.isFetching.value,
    failed: tariff.isError.value,
  }),
)
const inviteOccupancy = computed(() => {
  if (
    !quota.value.counts ||
    !['available', 'full'].includes(quota.value.status) ||
    !members.isSuccess.value ||
    !invitations.isSuccess.value ||
    members.isFetching.value ||
    invitations.isFetching.value
  )
    return null
  const activeCount = active.value.filter((item) => item.status === 'ACTIVE').length
  const pending = invitations.data.value?.filter((item) => item.status === 'PENDING').length ?? 0
  if (activeCount + pending !== quota.value.counts.used) return null
  return { active: activeCount, pending }
})
const canInvite = computed(() => !!activeTenant() && quota.value.canCreate)
const tariffRoute = { name: 'settings-tariff', query: { from: 'team' } }
const quotaTitle = computed(() => {
  const counts = quota.value.counts
  const assignment = tariff.data.value?.assignment
  if (counts && assignment)
    return `${tariffLabel(assignment.tariffId)} · Занято ${counts.used} из ${counts.limit} мест`
  switch (quota.value.status) {
    case 'required':
      return 'Выберите тариф, чтобы приглашать участников'
    case 'unassigned':
      return 'Тариф не назначен'
    case 'loading':
      return 'Проверяем места команды…'
    default:
      return 'Не удалось проверить места команды'
  }
})
const quotaMessage = computed(() => {
  switch (quota.value.status) {
    case 'loading':
      return quota.value.counts ? 'Обновляем данные о местах команды…' : ''
    case 'unavailable':
      return quota.value.counts
        ? 'Показаны последние данные. Повторите проверку, чтобы приглашать участников.'
        : 'Повторите проверку, чтобы приглашать участников.'
    case 'required':
      return 'После назначения тарифа вы сможете создать приглашение.'
    case 'unassigned':
      return ''
  }
  const occupancy = inviteOccupancy.value
  const composition = occupancy
    ? `${occupancy.active} ${plural(occupancy.active, 'участник', 'участника', 'участников')} и ${occupancy.pending} ${plural(occupancy.pending, 'действующее приглашение', 'действующих приглашения', 'действующих приглашений')}.`
    : 'Участники и действующие приглашения занимают места команды.'
  return quota.value.status === 'full'
    ? `${composition} Чтобы пригласить коллегу, освободите место или выберите другой тариф.`
    : composition
})
function openInvite() {
  if (canInvite.value) inviteOpen.value = true
}

watch(context, () => {
  inviteOpen.value = false
  notice.value = null
  leaving.value = false
  sessionError.value = null
  selfContext.value = null
})
async function refreshOwnSession() {
  const target = selfContext.value
  if (!target || refreshingSession.value || target.key !== context.value) return
  refreshingSession.value = true
  sessionError.value = null
  try {
    await session.refresh()
    if (
      currentUserId.value === target.userId &&
      (target.key === context.value ||
        !session.memberships.some((item) => item.tenantId === target.tenantId))
    )
      await router.replace({ name: 'radar' })
  } catch (error) {
    if (target.key === context.value) sessionError.value = error
  } finally {
    refreshingSession.value = false
  }
}
async function refreshAfterSelfChange(self: boolean) {
  if (!self) return
  const target = { tenantId: session.tenantId, userId: currentUserId.value, key: context.value }
  selfContext.value = target
  leaving.value = true
  if (target.tenantId) {
    await queryClient.cancelQueries({ queryKey: tenantScope(target.tenantId) })
    queryClient.removeQueries({ queryKey: tenantScope(target.tenantId) })
  }
  if (target.key === context.value) await refreshOwnSession()
}
async function onRoleChanged(member: Member, _role: string, self: boolean) {
  if (!self)
    notice.value = {
      title: `Роль изменена: ${member.displayName}`,
      message: 'Изменение применено.',
    }
  await refreshAfterSelfChange(self)
}
async function onRevoked(member: Member, self: boolean) {
  if (!self)
    notice.value = {
      title: `Доступ отозван: ${member.displayName}`,
      message: 'История работы сохранена.',
    }
  await refreshAfterSelfChange(self)
}
function onInvitationIssued(result: IssuedInvitation) {
  // Keep only presentation text; the one-time code stays inside the open dialog.
  notice.value = {
    title: 'Приглашение создано',
    message: `Роль: ${roleLabel(result.invitation.role)}. Код показан только в открытом диалоге.`,
  }
}
function onInvitationRevoked() {
  notice.value = { title: 'Приглашение отозвано', message: 'Код больше не предоставляет доступ.' }
}

const membersPending = members.isPending
const membersError = members.isError
const membersErrorCause = members.error
const invitationsPending = invitations.isPending
const invitationsError = invitations.isError
const invitationsAsOf = invitations.dataUpdatedAt
const memberList = members.data
const invitationList = invitations.data
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 md:gap-5">
    <SettingsPageHead title="Команда и доступ" :hide-tabs="!allowed" />
    <section v-if="leaving" class="rounded-card border border-line bg-paper p-4 md:p-5 lg:p-6">
      <UiErrorState
        v-if="sessionError"
        :error="sessionError"
        title="Доступ изменён. Не удалось обновить сессию"
        @retry="refreshOwnSession"
      />
      <p v-else role="status" class="text-sm text-muted">Обновляем доступ…</p>
      <p v-if="sessionError" class="mt-3 text-sm text-muted">
        Изменение подтверждено. Повторяется только загрузка прав, без повторной команды.
      </p>
    </section>
    <section
      v-else-if="!allowed"
      class="flex flex-col gap-4 rounded-card border border-line bg-paper p-4 md:p-5 lg:p-6"
    >
      <h2 class="text-xl leading-7 font-semibold">Раздел доступен владельцу</h2>
      <p class="text-sm leading-5 text-muted">
        Ваша роль — менеджер. Управлять участниками и приглашениями может владелец рабочего
        пространства.
      </p>
      <UiButton
        variant="secondary"
        class="w-full md:w-[220px]"
        @click="router.push({ name: 'radar' })"
        >Перейти в Radar</UiButton
      >
    </section>
    <template v-else>
      <div
        v-if="staleFailure || notice"
        :role="staleFailure ? 'alert' : 'status'"
        class="rounded-card p-4 text-sm leading-5"
        :class="staleFailure ? 'bg-danger-pale' : 'bg-success-pale'"
      >
        <p :class="staleFailure ? 'text-danger' : 'text-success'">
          {{ staleFailure ? '! Не удалось обновить команду' : `✓ ${notice!.title}` }}
        </p>
        <p class="mt-1.5">
          {{
            staleFailure
              ? 'Показаны последние загруженные данные. Повторите обновление.'
              : notice!.message
          }}
        </p>
      </div>
      <section
        class="flex min-w-0 flex-col gap-3.5 rounded-card bg-paper p-4 shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6"
        aria-labelledby="members-title"
      >
        <div
          class="flex flex-wrap items-center justify-between gap-2 md:gap-x-4 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-y-1"
        >
          <h3
            id="members-title"
            ref="membersTitle"
            tabindex="-1"
            class="text-xl leading-[26px] font-semibold text-ink"
          >
            Участники с доступом
          </h3>
          <UiButton
            variant="secondary"
            class="w-full md:w-[238px] lg:row-span-2 disabled:border-transparent disabled:bg-panel disabled:opacity-100"
            :disabled="!canInvite"
            aria-describedby="team-quota"
            @click="openInvite"
          >
            Пригласить участника
            <img :src="invitePlus" alt="" />
          </UiButton>
          <p class="hidden w-full text-[15px] leading-[22px] lg:block">
            Владелец управляет командой. Менеджеры работают с рисками и диалогами, фиксируют
            действия и оплаты.
          </p>
        </div>
        <div
          id="team-quota"
          role="region"
          aria-label="Места команды"
          class="flex flex-col gap-1 rounded-xl bg-[#f0f5fb] px-3.5 pt-3 pb-1.5 text-[15px] leading-[22px]"
        >
          <div role="status">
            <p class="text-base font-semibold">{{ quotaTitle }}</p>
            <p v-if="quotaMessage" class="mt-1 text-[#495b72]">{{ quotaMessage }}</p>
          </div>
          <RouterLink
            v-if="quota.status === 'full' || quota.status === 'required'"
            :to="tariffRoute"
            class="mt-1 inline-flex min-h-9 w-fit items-center rounded-sm font-semibold text-link hover:underline focus-visible:outline-2 focus-visible:outline-link"
            >{{ quota.status === 'required' ? 'Выбрать тариф' : 'Сравнить тарифы' }}</RouterLink
          >
          <UiButton
            v-if="quota.status === 'unavailable'"
            variant="secondary"
            class="mt-1 w-fit"
            @click="tariff.refetch()"
            >Проверить места</UiButton
          >
        </div>
        <p class="text-[15px] leading-[22px] text-[#495b72] lg:hidden">
          Владелец управляет командой. Менеджеры работают с рисками и диалогами, фиксируют действия
          и оплаты.
        </p>
        <div v-if="initialFailure" role="alert" class="flex flex-col gap-3 text-sm">
          <p class="font-semibold">Не удалось загрузить команду</p>
          <p class="text-muted">Проверьте соединение и повторите попытку.</p>
          <UiButton variant="secondary" class="w-full md:w-auto md:self-start" @click="refreshLists"
            >Повторить загрузку</UiButton
          >
        </div>
        <div v-if="membersPending" role="status" aria-label="Загрузка команды">
          <div class="pt-4">
            <div
              v-for="i in 4"
              :key="i"
              class="px-4 pt-4"
              :style="{ height: i === 4 ? '46px' : '62px' }"
            >
              <UiSkeleton
                class="w-[210px] max-w-full rounded bg-line md:w-[400px]"
                style="height: 14px; border-radius: 4px; background-color: var(--color-line)"
              />
            </div>
          </div>
        </div>
        <UiErrorState
          v-if="membersError && !memberList && !initialFailure"
          :error="membersErrorCause"
          title="Не удалось загрузить участников"
          @retry="members.refetch()"
        />
        <MembersTable
          v-if="memberList"
          :key="context"
          :tenant-id="tenantId"
          :members="active"
          :all-members="memberList"
          :current-user-id="currentUserId"
          :time-zone="timeZone"
          @role-changed="onRoleChanged"
          @revoked="onRevoked"
        />
      </section>
      <section
        v-if="disabled.length"
        class="flex min-w-0 flex-col gap-3.5 rounded-card bg-paper p-4 shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6"
        aria-labelledby="disabled-title"
      >
        <h3 id="disabled-title" class="text-xl leading-[26px] font-semibold text-ink">
          Без доступа
        </h3>
        <p class="text-sm leading-5 text-muted">История работы этих участников сохранена.</p>
        <MembersTable
          :tenant-id="tenantId"
          :members="disabled"
          :all-members="memberList ?? []"
          :current-user-id="currentUserId"
          :time-zone="timeZone"
        />
      </section>
      <section
        v-if="!initialFailure"
        class="flex min-w-0 flex-col gap-3.5 rounded-card bg-paper p-4 shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6"
        aria-labelledby="invitations-title"
      >
        <h3 id="invitations-title" class="text-xl leading-[26px] font-semibold text-ink">
          Приглашения
        </h3>
        <p class="text-[15px] leading-[22px] text-[#495b72]">
          Одноразовый код действует 7 дней. Скопируйте его при создании и передайте коллеге
          самостоятельно.
        </p>
        <div v-if="invitationsPending" role="status" aria-label="Загрузка приглашений">
          <p class="text-sm leading-5 text-muted">Загружаем приглашения...</p>
        </div>
        <template v-if="invitationsError && !invitationList">
          <div role="alert" class="rounded-card bg-danger-pale p-4 text-sm leading-5">
            <p class="text-danger">! Не удалось загрузить приглашения</p>
            <p class="mt-1.5">Список участников доступен.</p>
          </div>
          <UiButton
            variant="secondary"
            class="w-full md:w-auto md:self-start"
            @click="invitations.refetch()"
            >Повторить загрузку</UiButton
          >
        </template>
        <InvitationsList
          v-if="invitationList?.length"
          :key="context"
          :tenant-id="tenantId"
          :invitations="invitationList"
          :as-of="invitationsAsOf"
          :time-zone="timeZone"
          @revoked="onInvitationRevoked"
        />
        <template v-else-if="invitationList">
          <h3 class="text-base leading-[22px] font-semibold">Ожидающих приглашений нет</h3>
          <p class="text-sm leading-5 text-muted">
            Чтобы предоставить доступ коллеге, создайте новое приглашение.
          </p>
        </template>
      </section>
      <UiButton
        v-if="staleFailure"
        variant="secondary"
        class="w-full md:w-auto md:self-start"
        @click="refreshLists"
        >Повторить обновление</UiButton
      >
      <InviteMemberDialog
        :key="context"
        v-model:open="inviteOpen"
        :tenant-id="tenantId"
        :context-key="currentUserId"
        :time-zone="timeZone"
        :occupancy="inviteOccupancy"
        :return-focus="() => membersTitle"
        @issued="onInvitationIssued"
      />
    </template>
  </div>
</template>
