<script setup lang="ts">
/**
 * Переписка только для чтения: контакт и канал, история сообщений с
 * разделителями по дням и подгрузкой более старых сверху с сохранением
 * якоря прокрутки, безопасная внешняя ссылка. Composer намеренно
 * отсутствует: ответ клиенту — только во внешнем канале.
 */
import { computed, nextTick, ref, toRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { formatDay } from '@/shared/lib'
import { UiButton, UiCard, UiEmptyState, UiErrorState, UiSkeleton } from '@/shared/ui'
import { isApiError } from '@/shared/api'
import {
  connectionStatusLabel,
  contactLabel,
  orderOldestFirst,
  toMessageBubble,
  useConversationQuery,
  useMessagesQuery,
  type MessageBubbleViewModel,
  type ActiveRisks,
} from '@/entities/conversation'
import lockIcon from './assets/lock.svg?no-inline'
import { RiskSeverityBadge, externalLinkUnavailableLabel } from '@/entities/risk'
import { useLocationsQuery } from '@/entities/location'
import { anchoredScrollTop } from '../model/scroll'
import MessageBubble from './MessageBubble.vue'

const props = defineProps<{
  tenantId: string
  conversationId: string
  timeZone: string
  riskReturn?: string | null
  activeRisks?: ActiveRisks | null
}>()

const detail = useConversationQuery(toRef(props, 'tenantId'), toRef(props, 'conversationId'))
const messages = useMessagesQuery(toRef(props, 'tenantId'), toRef(props, 'conversationId'))

const locations = useLocationsQuery(toRef(props, 'tenantId'))
const isVk = computed(() => detail.data.value?.channel.provider === 'VK_COMMUNITY')
const locationName = computed(
  () =>
    locations.data.value?.find((item) => item.id === detail.data.value?.conversation.locationId)
      ?.name ?? null,
)
const forbidden = computed(() => isApiError(detail.error.value) && detail.error.value.isForbidden)
const notFound = computed(() => isApiError(detail.error.value) && detail.error.value.isNotFound)
const contactName = computed(() =>
  detail.data.value ? contactLabel(detail.data.value.contact) : null,
)
const channelLine = computed(() => {
  const channel = detail.data.value?.channel
  if (!channel) return null
  return [
    isVk.value ? 'VK' : channel.provider === 'CONNECTED_BUSINESS_BOT' ? 'Telegram' : null,
    channel.name,
    locationName.value,
  ]
    .filter(Boolean)
    .join(' · ')
})
const externalUrl = computed(() => detail.data.value?.externalLink.url ?? null)
const unavailableText = computed(() =>
  detail.data.value
    ? externalLinkUnavailableLabel(detail.data.value.externalLink.unavailableReason)
    : null,
)

const bubbles = computed(() =>
  orderOldestFirst(messages.data.value?.pages ?? []).map(toMessageBubble),
)

/** Сообщения по дням в порядке чтения. */
const groups = computed(() => {
  const result: { key: string; label: string; items: MessageBubbleViewModel[] }[] = []
  for (const bubble of bubbles.value) {
    const label = formatDay(bubble.sentAt, props.timeZone) ?? ''
    const last = result.at(-1)
    if (last && last.label === label) last.items.push(bubble)
    else result.push({ key: `${label}-${bubble.id}`, label, items: [bubble] })
  }
  return result
})

const container = ref<HTMLElement | null>(null)

// Первая загрузка: прокрутка к последнему сообщению.
watch(
  () =>
    [
      props.conversationId,
      messages.data.value?.pages.length === 1 && bubbles.value.length,
    ] as const,
  async () => {
    if (messages.data.value?.pages.length !== 1) return
    await nextTick()
    const element = container.value
    if (element) element.scrollTop = element.scrollHeight
  },
  { immediate: true },
)

/** Подгружает более старые сообщения, не сдвигая читаемое место. */
async function loadOlder(): Promise<void> {
  const element = container.value
  const previousTop = element?.scrollTop ?? 0
  const previousHeight = element?.scrollHeight ?? 0
  await messages.fetchNextPage()
  await nextTick()
  if (element) {
    element.scrollTop = anchoredScrollTop(previousTop, previousHeight, element.scrollHeight)
  }
}
</script>

<template>
  <UiCard as="section" aria-labelledby="conversation-title" :padded="false" class="thread-panel">
    <div
      v-if="detail.isPending.value"
      role="status"
      aria-label="Загрузка переписки"
      class="flex flex-col gap-3"
    >
      <UiSkeleton class="h-7 w-56" />
      <UiSkeleton class="h-4 w-40" />
      <UiSkeleton class="mt-4 h-48 w-full" />
    </div>

    <UiEmptyState
      v-else-if="notFound || forbidden"
      :title="forbidden ? 'Переписка недоступна' : 'Переписка не найдена'"
      description="Её нет в этой организации или ссылка устарела."
    />

    <UiErrorState
      v-else-if="detail.isError.value || !detail.data.value"
      :error="detail.error.value"
      title="Не удалось загрузить переписку"
      @retry="detail.refetch()"
    />

    <template v-else>
      <header class="thread-header">
        <div class="thread-contact min-w-0">
          <h2 id="conversation-title" class="thread-contact-name break-words text-ink">
            {{ contactName }}
          </h2>
          <p class="thread-source text-muted">{{ channelLine }}</p>
          <p
            :class="
              detail.data.value.channel.status === 'ACTIVE'
                ? 'sr-only'
                : 'thread-source text-warning'
            "
          >
            {{ detail.data.value.channel.name }} ·
            {{ connectionStatusLabel(detail.data.value.channel.status) }}
          </p>
        </div>
        <div
          class="thread-header-actions"
          :class="
            riskReturn && !externalUrl && (!unavailableText || isVk) ? 'thread-return-only' : ''
          "
        >
          <RouterLink v-if="riskReturn" :to="riskReturn" class="thread-risk-return"
            >К риску</RouterLink
          >
          <a
            v-if="externalUrl"
            :href="externalUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex h-10 items-center rounded-control border border-line bg-paper px-4 text-sm font-semibold text-ink hover:bg-canvas"
          >
            Открыть в {{ isVk ? 'VK' : 'Telegram' }}
          </a>
          <p v-else-if="unavailableText && !isVk" class="text-sm text-muted">
            {{ unavailableText }}
          </p>
        </div>
      </header>

      <div v-if="activeRisks && activeRisks.count > 0" class="thread-risk-summary">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <strong class="text-sm font-semibold"
            >{{ activeRisks.count }}
            {{
              activeRisks.count === 1
                ? 'активный риск'
                : activeRisks.count < 5
                  ? 'активных риска'
                  : 'активных рисков'
            }}</strong
          ><RiskSeverityBadge v-if="activeRisks.maxSeverity" :severity="activeRisks.maxSeverity" />
        </div>
        <RouterLink :to="riskReturn ?? { name: 'radar' }" class="thread-open-radar"
          >Открыть Радар</RouterLink
        >
      </div>

      <div
        v-if="messages.isPending.value"
        role="status"
        aria-label="Загрузка сообщений"
        class="flex flex-col gap-3"
      >
        <UiSkeleton class="h-14 w-2/3" />
        <UiSkeleton class="h-14 w-2/3 self-end" />
        <UiSkeleton class="h-14 w-1/2" />
      </div>
      <UiErrorState
        v-else-if="messages.isError.value && !bubbles.length"
        :error="messages.error.value"
        title="Не удалось загрузить сообщения"
        @retry="messages.refetch()"
      />
      <p v-else-if="!bubbles.length" class="py-6 text-center text-sm text-muted">
        Сообщений в этой переписке пока нет.
      </p>
      <div
        v-else
        ref="container"
        class="thread-messages"
        role="region"
        aria-label="Сообщения"
        tabindex="0"
      >
        <div class="flex justify-center">
          <UiButton
            v-if="messages.hasNextPage.value"
            variant="secondary"
            size="sm"
            :loading="messages.isFetchingNextPage.value"
            @click="loadOlder"
          >
            Показать более ранние
          </UiButton>
          <p v-else class="text-xs text-muted">Начало переписки</p>
        </div>
        <div class="message-groups">
          <section
            v-for="group in groups"
            :key="group.key"
            :aria-label="group.label"
            class="flex flex-col gap-3"
          >
            <p class="thread-day">{{ group.label }}</p>
            <ul class="flex flex-col gap-3">
              <MessageBubble
                v-for="bubble in group.items"
                :key="bubble.id"
                :bubble="bubble"
                :time-zone="timeZone"
              />
            </ul>
          </section>
        </div>
      </div>
      <p class="thread-readonly">
        <span class="thread-lock"><img :src="lockIcon" alt="" /></span
        ><span>
          {{
            isVk
              ? 'Только просмотр. Ответьте клиенту от имени сообщества в VK.'
              : 'Ответ клиенту — только во внешнем канале.'
          }}
        </span>
      </p>
    </template>
  </UiCard>
</template>

<style scoped>
.thread-panel {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 14px;
  padding: 18px;
  border: 0;
  border-radius: 24px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px #3c587d0e;
  overflow: hidden;
}
.thread-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--color-line);
  padding-bottom: 14px;
}
.thread-contact-name {
  font-size: 20px;
  line-height: 26px;
  font-weight: 600;
}
.thread-source {
  margin-top: 4px;
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.thread-header-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.thread-risk-return {
  display: inline-flex;
  min-height: 46px;
  width: 202px;
  max-width: 100%;
  align-items: center;
  justify-content: center;
  padding: 8px 16px;
  border-radius: 20px;
  background: var(--color-brand);
  color: white;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.thread-risk-summary {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  min-height: 62px;
  border-radius: 16px;
  background: var(--color-panel);
}
.thread-open-radar {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid #748298;
  border-radius: 20px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  background: white;
}
.thread-messages {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.thread-messages > div:first-child {
  flex-shrink: 0;
}
.thread-messages :deep(.ui-button) {
  border: 1px solid #748298;
  border-radius: 20px;
  min-height: 44px;
  font-weight: 400;
}
.message-groups {
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  gap: 16px;
  margin-top: auto;
}
.thread-day {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--color-muted);
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
  white-space: nowrap;
}
.thread-day::before,
.thread-day::after {
  content: '';
  height: 1px;
  flex: 1;
  background: var(--color-line);
}
.thread-readonly {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid var(--color-line);
  color: var(--color-muted);
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
}
.thread-lock {
  display: flex;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}
@media (min-width: 1024px) {
  .thread-panel {
    gap: 16px;
    padding: 24px;
  }
  .thread-contact-name {
    font-size: 22px;
    line-height: 28px;
  }
  .thread-source {
    font-size: 14px;
    line-height: 20px;
  }
}
@media (max-width: 767px) {
  .thread-panel {
    height: calc(100dvh - 174px);
    min-height: 530px;
    gap: 8px;
    padding: 16px;
  }
  .thread-header {
    grid-template-columns: minmax(0, 1fr);
    padding-bottom: 8px;
  }
  .thread-header-actions.thread-return-only,
  .thread-header-actions:empty {
    display: none;
  }
  .thread-contact-name {
    font-size: 22px;
    line-height: 28px;
  }
  .thread-source {
    font-size: 14px;
    line-height: 20px;
  }
  .thread-risk-return {
    display: none;
  }
  .thread-risk-summary {
    min-height: 68px;
    gap: 8px;
    padding: 8px;
  }
  .thread-risk-summary > div {
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .thread-open-radar {
    min-width: 144px;
  }
  .thread-messages {
    gap: 8px;
  }
  .message-groups {
    margin-top: 0;
    gap: 8px;
  }
  .thread-readonly {
    padding-top: 12px;
  }
}
</style>
