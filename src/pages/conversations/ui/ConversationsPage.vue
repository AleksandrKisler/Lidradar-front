<script setup lang="ts">
/**
 * Диалоги: список и переписка. На широком экране — две панели, на узком —
 * отдельные состояния маршрута: список либо переписка с возвратом к списку.
 * Фильтры живут в query-строке и сохраняются при открытии переписки.
 */
import { computed } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { UiCard, UiEmptyState, UiGlyph, UiIcon } from '@/shared/ui'
import { sanitizeReturnPath } from '@/shared/lib'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import {
  conversationKeys,
  useConversationsQuery,
  type ConversationFilters,
} from '@/entities/conversation'
import { ConversationList } from '@/widgets/conversation-list'
import { ConversationThread } from '@/widgets/conversation-thread'
import { conversationFiltersToQuery, parseConversationFilters } from '../model/filters-query'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const queries = useQueryClient()
const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const tenantId = computed(() => session.tenantId)
const filters = computed(() => parseConversationFilters(route.query))
const listQuery = useConversationsQuery(tenantId, filters)
const selectedRisks = computed(
  () =>
    listQuery.data.value?.pages
      .flatMap((page) => page.items)
      .find((item) => item.conversation.id === conversationId.value)?.activeRisks ?? null,
)
const organization = useOrganizationQuery(tenantId)
const timeZone = computed(() => organization.data.value?.defaultTimezone ?? 'UTC')

/** Идентификатор из адреса: неверный формат — «не найдено» без запроса. */
const rawConversationId = computed(() => {
  const raw = route.params.conversationId
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' && value !== '' ? value : null
})
const conversationId = computed(() =>
  rawConversationId.value && UUID_PATTERN.test(rawConversationId.value)
    ? rawConversationId.value
    : null,
)
const detailOpen = computed(() => rawConversationId.value !== null)
const riskReturn = computed(() => {
  const path = sanitizeReturnPath(route.query.riskReturn)
  return path && /^\/risks\/[0-9a-f-]{36}(?:[?#]|$)/i.test(path) ? path : null
})
const analyticsReturn = computed(() => {
  const path = sanitizeReturnPath(route.query.returnTo)
  return session.can('analytics.read') && path && /^\/analytics(?:[?#]|$)/.test(path) ? path : null
})

function refresh(): void {
  if (!tenantId.value) return
  void queries.invalidateQueries({ queryKey: conversationKeys.list(tenantId.value, filters.value) })
  if (conversationId.value)
    void queries.invalidateQueries({
      queryKey: conversationKeys.detail(tenantId.value, conversationId.value),
    })
}

function setFilters(next: ConversationFilters): void {
  void router.replace({
    query: {
      ...conversationFiltersToQuery(next),
      ...(riskReturn.value ? { riskReturn: riskReturn.value } : {}),
      ...(analyticsReturn.value ? { returnTo: analyticsReturn.value } : {}),
    },
  })
}
</script>

<template>
  <div class="vnext conversations-page">
    <RouterLink
      v-if="analyticsReturn"
      :to="analyticsReturn"
      class="inline-flex min-h-11 items-center gap-2 self-start rounded-button border border-line bg-paper px-4 text-sm font-medium"
    >
      <UiIcon name="arrow-back" class="size-4" />К аналитике
    </RouterLink>
    <div v-if="riskReturn" class="conversation-backbar md:hidden">
      <RouterLink
        :to="riskReturn"
        class="inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-link"
        ><UiIcon name="arrow-back" class="size-5" />К риску</RouterLink
      >
      <button type="button" class="refresh-dialogs" aria-label="Обновить диалоги" @click="refresh">
        <UiGlyph name="refresh" class="size-5" />
      </button>
    </div>
    <header
      class="conversations-heading relative pr-14"
      :class="riskReturn ? 'hidden md:block' : ''"
    >
      <button
        type="button"
        class="absolute top-0 right-0 flex size-[46px] items-center justify-center rounded-full border border-line bg-paper text-ink"
        aria-label="Обновить диалоги"
        @click="refresh"
      >
        <UiGlyph name="refresh" class="size-5" />
      </button>
      <h1 class="text-[32px] leading-10 font-semibold lg:text-[44px] lg:leading-[55px]">Диалоги</h1>
      <p class="conversations-subtitle text-muted">
        Переписка и связанные риски — контекст перед ответом клиенту
      </p>
    </header>
    <div class="conversations-split">
      <div class="conversation-column min-w-0" :class="detailOpen ? 'hidden md:block' : ''">
        <ConversationList
          v-if="tenantId"
          :tenant-id="tenantId"
          :filters="filters"
          :selected-id="conversationId"
          :time-zone="timeZone"
          @update:filters="setFilters"
        />
      </div>
      <div
        class="conversation-column min-w-0"
        :class="detailOpen ? 'flex flex-col gap-3' : 'hidden md:block'"
      >
        <RouterLink
          v-if="detailOpen && !riskReturn"
          :to="{ name: 'conversations', query: route.query }"
          class="inline-flex items-center gap-1 text-sm font-medium text-brand-dark hover:underline md:hidden"
        >
          <UiIcon name="arrow-back" class="size-5" />К списку
        </RouterLink>
        <ConversationThread
          v-if="tenantId && conversationId"
          :key="conversationId"
          :tenant-id="tenantId"
          :conversation-id="conversationId"
          :risk-return="riskReturn"
          :active-risks="selectedRisks"
          :time-zone="timeZone"
        />
        <UiCard v-else-if="detailOpen" :padded="false">
          <UiEmptyState
            title="Переписка не найдена"
            description="Проверьте ссылку: такой переписки нет в этой организации."
          />
        </UiCard>
        <UiCard v-else :padded="false">
          <UiEmptyState
            title="Выберите диалог"
            description="Откройте переписку, чтобы увидеть историю перед ответом."
          />
        </UiCard>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vnext {
  --color-muted: #556176;
}
.conversations-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.conversation-backbar {
  display: flex;
  min-height: 46px;
  align-items: center;
  justify-content: space-between;
}
.refresh-dialogs {
  display: flex;
  width: 46px;
  height: 46px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-line);
  border-radius: 50%;
  background: white;
}
.conversations-heading h1 {
  font-size: 32px;
  line-height: 40px;
}
.conversations-subtitle {
  margin-top: 4px;
  font-size: 16px;
  line-height: 22px;
}
.conversations-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
@media (min-width: 768px) {
  .conversations-page {
    gap: 20px;
  }
  .conversation-backbar {
    display: none;
  }
  .conversations-heading h1 {
    font-size: 36px;
    line-height: 44px;
  }
  .conversations-split {
    grid-template-columns: 288px minmax(0, 1fr);
    height: calc(100dvh - 252px);
    min-height: 420px;
    align-items: stretch;
  }
  .conversation-column {
    min-height: 0;
    height: 100%;
  }
}
@media (min-width: 1024px) {
  .conversations-page {
    gap: 14px;
  }
  .conversations-heading h1 {
    font-size: 44px;
    line-height: 55px;
  }
  .conversations-subtitle {
    margin-top: 6px;
    font-size: 17px;
    line-height: 24px;
  }
  .conversations-split {
    grid-template-columns: 360px minmax(0, 1fr);
    gap: 16px;
    height: calc(100dvh - 240px);
  }
}
</style>
