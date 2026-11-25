<script setup lang="ts">
import { computed, nextTick, ref, toRef } from 'vue'
import { RouterLink } from 'vue-router'
import { UiSkeleton } from '@/shared/ui'
import { useTelegramLinkQuery } from '@/entities/notification'
import { TelegramNotifyDialog } from '@/features/link-telegram'

const props = defineProps<{ tenantId: string; timeZone: string | null }>()
const status = useTelegramLinkQuery(toRef(props, 'tenantId'))
const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const linked = computed(() => status.data.value?.linked === true)
const label = computed(() =>
  linked.value || status.isError.value
    ? 'Уведомления в Telegram'
    : 'Подключить уведомления в Telegram',
)

async function closeDialog(): Promise<void> {
  open.value = false
  await nextTick()
  trigger.value?.focus()
}
</script>

<template>
  <section class="integration-notifications" aria-label="Личные уведомления в Telegram">
    <header class="notifications-heading">
      <div>
        <h3>Личные уведомления</h3>
        <p>Telegram</p>
      </div>
      <span v-if="!status.isPending.value && !status.isError.value" role="status">{{
        linked ? 'Подключены' : 'Не подключены'
      }}</span>
    </header>
    <div
      v-if="status.isPending.value"
      role="status"
      aria-label="Загружаем статус личных уведомлений"
    >
      <UiSkeleton class="integration-notifications__skeleton" aria-hidden="true" />
    </div>
    <div v-if="status.isError.value" class="integration-notifications__error" role="alert">
      <p>Статус уведомлений недоступен</p>
      <button
        type="button"
        class="integration-notifications__retry integration-notifications__link"
        :disabled="status.isFetching.value"
        @click="status.refetch()"
      >
        Повторить
      </button>
    </div>
    <p class="integration-notifications__helper">
      Получайте личные оповещения LidRadar в Telegram. Переписка клиентов подключается отдельно.
    </p>
    <div class="notifications-actions">
      <button
        v-if="!status.isError.value"
        ref="trigger"
        type="button"
        class="notifications-connect"
        :aria-label="label"
        :disabled="status.isPending.value"
        @click="open = true"
      >
        {{ linked ? 'Уведомления в Telegram' : 'Подключить уведомления' }}</button
      ><RouterLink
        :to="{ name: 'settings-notifications' }"
        class="integration-notifications__settings integration-notifications__link"
        >Настройки уведомлений</RouterLink
      >
    </div>
    <TelegramNotifyDialog v-if="open" :tenant-id="tenantId" @close="closeDialog" />
  </section>
</template>

<style scoped>
.integration-notifications {
  min-width: 0;
}
.integration-notifications__link {
  color: var(--color-link);
  text-align: left;
  overflow-wrap: anywhere;
  border-radius: 4px;
}
.integration-notifications__link:hover {
  text-decoration: underline;
}
.integration-notifications__link:focus-visible {
  outline: 2px solid var(--color-brand, #0071e3);
  outline-offset: 3px;
}
.integration-notifications__skeleton {
  width: 126px;
  max-width: calc(100vw - 90px);
  height: 14px;
  background: var(--color-analytics-line);
  border-radius: 6px;
}
.integration-notifications__error {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--color-secondary, #565b64);
}
.integration-notifications__retry {
  min-height: 44px;
  min-width: 44px;
}
.integration-notifications__retry:disabled {
  opacity: 0.6;
}
@media (prefers-reduced-motion: reduce) {
  .integration-notifications__skeleton {
    animation: none;
  }
}
</style>

<style scoped>
.integration-notifications {
  padding: 24px;
  border-radius: 24px;
  background: var(--color-paper);
  font-size: 15px;
  line-height: 22px;
  box-shadow: 0 4px 16px rgb(60 88 125 / 5%);
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.notifications-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.notifications-heading h3 {
  font-size: 22px;
  line-height: 28px;
  font-weight: 600;
}
.notifications-heading p {
  margin-top: 6px;
  color: var(--color-secondary);
}
.notifications-heading > span {
  min-height: 26px;
  display: flex;
  align-items: center;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.integration-notifications__helper {
  padding: 0;
  margin: 0;
  font-size: 16px;
  line-height: 22px;
}
.notifications-actions {
  display: flex;
  gap: 10px;
  margin-top: auto;
  align-items: center;
}
.notifications-connect {
  min-height: 44px;
  padding: 8px 16px;
  border: 1px solid var(--color-secondary);
  border-radius: 20px;
  font-weight: 600;
  font-size: 15px;
  line-height: 22px;
}
.notifications-connect:disabled {
  opacity: 0.6;
}
.integration-notifications__settings {
  display: flex;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  flex: initial;
  margin: 0;
  min-height: 44px;
  align-items: center;
}
.notifications-connect:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 3px;
}
@media (max-width: 1023px) {
  .integration-notifications {
    padding: 20px;
    gap: 14px;
  }
  .notifications-heading {
    align-items: flex-start;
  }
  .notifications-heading > div {
    display: contents;
  }
  .notifications-heading {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px;
  }
  .notifications-heading h3 {
    grid-column: 1/-1;
  }
  .notifications-heading p {
    margin: 0;
  }
  .notifications-heading > span {
    align-self: center;
  }
  .notifications-actions {
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
  }
  .notifications-connect {
    width: 100%;
  }
  .integration-notifications__settings {
    flex-basis: auto;
  }
}
@media (max-width: 767px) {
  .integration-notifications {
    padding: 16px;
    gap: 14px;
  }
}
</style>

<style scoped>
.integration-notifications__helper,
.notifications-heading p {
  color: #556176;
}
.notifications-connect {
  border-color: #748298;
}
</style>

<style scoped>
@media (max-width: 767px) {
  .integration-notifications__skeleton {
    width: 130px;
    height: 18px;
  }
}
</style>

<style scoped>
@media (min-width: 1024px) {
  .notifications-connect {
    width: 239px;
    flex-shrink: 0;
  }
}
</style>
