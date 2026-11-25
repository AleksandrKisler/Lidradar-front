<script setup lang="ts">
/**
 * Одно сообщение. Направление читается по подписи автора, а не только по
 * выравниванию; удалённое у поставщика сообщение показывает заглушку;
 * вложения — метаданные без ссылки на скачивание.
 */
import { computed } from 'vue'
import { formatDateTime, formatTime } from '@/shared/lib'
import imageIcon from './assets/image.svg?no-inline'
import type { MessageBubbleViewModel } from '@/entities/conversation'

const props = defineProps<{ bubble: MessageBubbleViewModel; timeZone: string }>()

const alignment = computed(() => {
  switch (props.bubble.direction) {
    case 'OUTGOING':
      return 'self-end bg-brand-pale'
    case 'SYSTEM':
      return 'self-center bg-canvas text-ink/70'
    default:
      return 'self-start bg-panel'
  }
})
</script>

<template>
  <li
    :class="['message-bubble', alignment]"
    :aria-label="`${bubble.author}, ${formatDateTime(bubble.sentAt, timeZone)}`"
  >
    <div class="message-meta">
      <span>{{ bubble.author }}</span
      ><time :datetime="bubble.sentAt">{{ formatTime(bubble.sentAt, timeZone) }}</time>
    </div>
    <p v-if="bubble.deleted" class="text-ink/70 italic">Сообщение удалено в мессенджере.</p>
    <p v-else-if="bubble.contentErased" class="text-ink/70 italic">
      Текст удалён по сроку хранения
    </p>
    <template v-else>
      <p v-if="bubble.text" class="break-words whitespace-pre-line text-ink">{{ bubble.text }}</p>
      <p v-else-if="bubble.type !== 'TEXT' && !bubble.attachments.length" class="text-ink/70">
        {{ bubble.typeLabel }}
      </p>
      <ul v-if="bubble.attachments.length" class="flex flex-col gap-1" aria-label="Вложения">
        <li
          v-for="attachment in bubble.attachments"
          :key="attachment.id"
          class="message-attachment"
        >
          <span v-if="attachment.mimeType?.startsWith('image/')" class="message-attachment-icon"
            ><span class="relative size-5"><img :src="imageIcon" alt="" /></span
          ></span>
          <span class="min-w-0"
            ><span class="block text-base font-semibold text-ink">{{ attachment.label }}</span
            ><span>{{ attachment.size }} · Вложение недоступно в LidRadar</span></span
          >
        </li>
      </ul>
    </template>
  </li>
</template>

<style scoped>
.message-bubble {
  display: flex;
  width: fit-content;
  max-width: 85%;
  min-width: 160px;
  flex-direction: column;
  gap: 8px;
  border-radius: 16px;
  padding: 12px 14px;
  font-size: 16px;
  line-height: 22px;
  overflow-wrap: anywhere;
}
.message-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 24px;
  width: 100%;
  color: var(--color-muted);
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
}
.message-meta time {
  flex-shrink: 0;
}
.message-attachment {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 14px;
  line-height: 20px;
  color: var(--color-muted);
}
.message-attachment-icon {
  display: flex;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: white;
}
@media (max-width: 767px) {
  .message-bubble {
    max-width: 92%;
    padding: 10px 12px;
    gap: 6px;
  }
  .message-attachment-icon {
    width: 32px;
    height: 32px;
  }
}
</style>
