<script setup lang="ts">
import { ref } from 'vue'
import { UiButton, UiErrorState, UiSkeleton } from '@/shared/ui'
import { useTelegramLinkQuery } from '@/entities/notification'
import check from './assets/telegram-check-v2.svg?no-inline'
import TelegramSettingsDialog from './TelegramSettingsDialog.vue'
const props = defineProps<{ tenantId: string; timeZone: string; telegramSelected: boolean }>()
const status = useTelegramLinkQuery(() => props.tenantId)
const dialog = ref(false)
const disconnectRequested = ref(false)
function manage() {
  disconnectRequested.value = status.data.value?.linked ?? false
  dialog.value = true
}
</script>
<template>
  <section
    class="flex min-w-0 flex-col gap-3.5 rounded-card bg-paper p-4 shadow-[0_4px_16px_rgba(60,88,125,0.05)] md:gap-4 md:p-[22px] lg:p-6"
    aria-labelledby="delivery-title"
  >
    <h3 id="delivery-title" class="text-xl leading-[26px] font-semibold text-ink">
      Куда приходят уведомления
    </h3>
    <div class="flex min-w-0 flex-col gap-3.5 md:gap-4 lg:gap-[7px]">
      <div v-if="status.isPending.value" role="status" aria-label="Загрузка Telegram">
        <UiSkeleton class="h-16 w-full" />
      </div>
      <UiErrorState
        v-else-if="!status.data.value"
        :error="status.error.value"
        title="Не удалось прочитать статус Telegram"
        @retry="status.refetch()"
      />
      <template v-else>
        <div class="flex min-w-0 flex-col gap-2 md:flex-row md:items-center lg:gap-3 lg:py-[5px]">
          <div class="flex min-w-0 flex-1 flex-col gap-[3px]">
            <h4 class="text-base leading-[22px] font-semibold text-ink">Личный Telegram</h4>
            <p class="text-[15px] leading-[22px] text-[#495b72] lg:text-ink">
              Бот для личных уведомлений. Переписка компании подключается в Интеграциях.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 md:shrink-0 lg:gap-3">
            <span
              class="inline-flex min-h-7 min-w-[107px] items-center justify-center gap-1.5 text-[15px] leading-[22px] font-semibold"
              :class="status.data.value.linked ? 'text-[#20664c]' : 'text-[#495b72]'"
            >
              <span v-if="status.data.value.linked" class="grid size-3.5 place-items-center">
                <img :src="check" alt="" />
              </span>
              {{ status.data.value.linked ? 'Подключён' : 'Не подключён' }}
            </span>
            <UiButton
              variant="plain"
              class="h-11! min-w-[128px] justify-start! px-4! text-link! hover:bg-action-pale lg:h-10! lg:min-w-[105px]"
              @click="manage"
            >
              {{ status.data.value.linked ? 'Управлять' : 'Подключить Telegram' }}
            </UiButton>
          </div>
        </div>
        <p v-if="status.isError.value" class="text-sm text-warning" role="alert">
          Статус не обновлён.
          <button type="button" class="underline" @click="status.refetch()">Повторить</button>
        </p>
      </template>
      <hr class="border-line" />
      <div class="contents lg:flex lg:flex-col lg:gap-[3px] lg:py-[5px]">
        <h4 class="text-base leading-[22px] font-semibold text-ink">Внутри LidRadar</h4>
        <p class="text-[15px] leading-[22px] text-[#495b72] lg:text-ink">
          Выберите доставку для каждого типа риска. Даже без уведомлений риски остаются в Radar.
        </p>
      </div>
    </div>
    <p
      v-if="status.data.value?.linked === false && telegramSelected"
      class="text-sm leading-5 text-muted"
    >
      Telegram выбран в правилах, но сообщения начнут приходить только после личной привязки.
    </p>
    <TelegramSettingsDialog
      v-if="dialog"
      :tenant-id="tenantId"
      :time-zone="timeZone"
      :disconnect="disconnectRequested"
      @close="dialog = false"
    />
  </section>
</template>
