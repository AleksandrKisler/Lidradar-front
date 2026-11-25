<script setup lang="ts">
/**
 * Строка списка переписок: контакт, время последнего сообщения, превью с
 * направлением и бейдж активных рисков. Вся строка — ссылка на переписку;
 * фильтры остаются в адресе.
 */
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { formatLongDateTime, formatTime } from '@/shared/lib'
import { UiGlyph } from '@/shared/ui'
import type { ConversationRowViewModel } from '@/entities/conversation'

const props = defineProps<{
  row: ConversationRowViewModel
  timeZone: string
  now: Date
  selected: boolean
  locationNames?: Record<string, string>
}>()

const route = useRoute()

/** D4 показывает компактное время; полная дата сохранена в доступном имени и tooltip. */
const lastLabel = computed(() =>
  props.row.lastAt ? formatTime(props.row.lastAt, props.timeZone) : null,
)
const lastSpoken = computed(() => {
  const date = props.row.lastAt ? new Date(props.row.lastAt) : null
  return date && !Number.isNaN(date.getTime()) ? formatLongDateTime(date, props.timeZone) : null
})

const previewPrefix = computed(() => {
  switch (props.row.previewDirection) {
    case 'OUTGOING':
      return 'Вы: '
    case 'SYSTEM':
      return 'Система: '
    default:
      return ''
  }
})
</script>

<template>
  <li>
    <RouterLink
      :to="{ name: 'conversation', params: { conversationId: row.id }, query: route.query }"
      :aria-current="selected ? 'page' : undefined"
      class="conversation-row"
      :class="selected ? 'conversation-row-selected' : ''"
    >
      <span class="conversation-row-heading">
        <span class="conversation-row-contact"
          ><span aria-hidden="true" class="conversation-avatar">{{ row.initials }}</span
          ><span class="min-w-0 font-semibold break-words">{{ row.contactName }}</span></span
        >
        <time
          v-if="lastLabel && row.lastAt"
          :datetime="row.lastAt"
          :title="lastSpoken ?? undefined"
          :aria-label="lastSpoken ?? undefined"
          class="conversation-row-time"
          >{{ lastLabel }}</time
        >
      </span>
      <span class="conversation-row-source">{{
        [
          row.providerLabel,
          row.channelName === row.providerLabel ? null : row.channelName,
          row.locationId ? locationNames?.[row.locationId] : null,
        ]
          .filter(Boolean)
          .join(' · ')
      }}</span>
      <span class="conversation-row-bottom">
        <span class="conversation-preview"
          ><template v-if="row.preview">{{ previewPrefix }}{{ row.preview }}</template
          ><template v-else>Сообщений пока нет</template></span
        >
        <span
          class="conversation-risk"
          :class="`conversation-risk-${row.risks.tone}`"
          :aria-label="row.risks.label"
          ><UiGlyph v-if="row.risks.count" name="circle-alert" class="size-3 shrink-0" /><span
            aria-hidden="true"
            >{{
              row.risks.count
                ? row.risks.label.replace(/ риск(?: · \d+)?$/, '') + ' · ' + row.risks.count
                : row.risks.label
            }}</span
          ><span class="sr-only">{{ row.risks.label }}</span></span
        >
      </span>
    </RouterLink>
  </li>
</template>

<style scoped>
.conversation-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 12px 10px;
  border: 1px solid transparent;
  border-bottom-color: var(--color-line);
  border-radius: 0;
  color: var(--color-ink);
}
.conversation-row:hover {
  background: var(--color-panel);
}
.conversation-row:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
}
.conversation-row-selected {
  border-color: var(--color-brand);
  border-radius: 16px;
  background: var(--color-action-pale);
}
.conversation-row-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  font-size: 14px;
  line-height: 20px;
}
.conversation-row-contact {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.conversation-avatar {
  display: flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--color-panel);
  color: var(--color-ink);
  font-size: 14px;
  line-height: 20px;
}
.conversation-row-time {
  flex-shrink: 0;
  max-width: 92px;
  font-size: 12px;
  line-height: 18px;
  text-align: right;
  color: var(--color-muted);
}
.conversation-row-source {
  font-size: 13px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.conversation-row-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--color-muted);
}
.conversation-preview {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.conversation-risk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-weight: 600;
}
.conversation-risk-danger {
  color: var(--color-sev-critical);
}
.conversation-risk-warning {
  color: var(--color-warning);
}
@media (min-width: 1024px) {
  .conversation-row {
    padding: 12px;
  }
  .conversation-row-heading {
    font-size: 15px;
    line-height: 22px;
  }
  .conversation-row-source {
    font-size: 14px;
    line-height: 20px;
  }
  .conversation-row-bottom {
    font-size: 13px;
    line-height: 18px;
  }
}
@media (max-width: 767px) {
  .conversation-row-heading {
    font-size: 15px;
    line-height: 22px;
  }
}
</style>
