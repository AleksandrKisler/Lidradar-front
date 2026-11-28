<script lang="ts">
import type { Schema } from '@/shared/api'
import { parseInstant, plural } from '@/shared/lib'

export const termsLabel = (value: string) => {
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return date ? `Условия от ${date[3]}.${date[2]}.${date[1]}` : `Условия: ${value}`
}
export const price = (value: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value / 100)

export function freeAccessCopy(free: Schema<'OrganizationTariff'>['freeAccess']): string {
  const unknown = 'Дата окончания бесплатного периода пока недоступна.'
  if (!free || free.status === 'UNKNOWN') return unknown
  if (free.status === 'NONE') return 'Для организации нет бесплатного периода.'
  if (free.status === 'UNAVAILABLE') return 'Не удалось прочитать срок бесплатного доступа.'
  const date = parseInstant(free.endsAt)
  if (!date) return unknown
  try {
    const label = new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: free.timeZone,
    })
      .format(date)
      .replace(/\sг\./, '')
    return `Бесплатный период ${free.expired ? 'закончился' : 'закончится'} ${label} (${free.timeZone}).`
  } catch {
    return unknown
  }
}
</script>

<script setup lang="ts">
import { computed, toRef } from 'vue'
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from 'reka-ui'
import {
  UiButton,
  vnextCloseIcon as closeIcon,
  keepTabInside,
  useDialogReturnFocus,
} from '@/shared/ui'
import { tariffLabel } from '@/entities/organization'

const props = withDefaults(
  defineProps<{
    open: boolean
    invoker?: HTMLElement | null | undefined
    catalog?: Schema<'TariffCatalog'> | undefined
    assignment?: Schema<'TariffAssignment'> | null | undefined
    onboarding?: boolean
    canCompare?: boolean
    organizationName?: string | undefined
    freeAccess?: Schema<'OrganizationTariff'>['freeAccess']
    freeAccessCopyOverride?: string | undefined
    selectedPlan?: Schema<'TariffPlan'> | null | undefined
  }>(),
  {
    invoker: undefined,
    catalog: undefined,
    assignment: undefined,
    onboarding: true,
    organizationName: undefined,
    freeAccess: undefined,
    freeAccessCopyOverride: undefined,
    selectedPlan: undefined,
  },
)
const emit = defineEmits<{ close: []; compare: [] }>()
const plan = computed(() => props.selectedPlan)
const displayedTerms = computed(() => {
  if (plan.value) return plan.value.termsVersion
  if (props.assignment) return props.assignment.termsVersion
  const versions = new Set(props.catalog?.items.map((item) => item.termsVersion) ?? [])
  return versions.size === 1 ? [...versions][0] : null
})
const restoreHelpFocus = useDialogReturnFocus(toRef(props, 'open'))
function closeHelp(event: Event) {
  if (props.invoker?.isConnected && !props.invoker.matches(':disabled')) {
    event.preventDefault()
    props.invoker.focus()
  } else restoreHelpFocus(event)
}
</script>

<template>
  <DialogRoot :open="open" @update:open="!$event && emit('close')">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-[#202b3e]/32" />
      <DialogContent
        :class="{ 'tariff-help-onboarding': onboarding, 'tariff-help-contextual': canCompare }"
        class="tariff-help vnext fixed z-50 flex flex-col rounded-[24px] bg-paper"
        @close-auto-focus="closeHelp"
        @keydown.capture="keepTabInside"
      >
        <header class="flex shrink-0 items-center justify-between gap-3">
          <DialogTitle class="font-semibold">Условия тарифов</DialogTitle>
          <DialogClose
            class="flex size-11 shrink-0 items-center justify-center rounded-full border border-[#748298]"
            aria-label="Закрыть окно"
            ><img :src="closeIcon" alt=""
          /></DialogClose>
        </header>
        <DialogDescription class="sr-only">Условия и ресурсы тарифов организации</DialogDescription>
        <div class="tariff-help-body min-h-0 flex-1 overflow-y-auto">
          <p v-if="organizationName || displayedTerms" class="text-[#556176]">
            <template v-if="!canCompare">{{ organizationName }}</template>
            <template v-if="displayedTerms">
              {{ organizationName && !canCompare ? ' · ' : '' }}
              {{
                canCompare
                  ? termsLabel(displayedTerms).replace(/^Условия/, 'Редакция')
                  : termsLabel(displayedTerms)
              }}
            </template>
          </p>
          <section v-if="plan || onboarding" class="rounded-xl bg-info-pale px-4 py-3">
            <h2 class="text-lg font-semibold">
              <span v-if="canCompare && assignment && !plan" class="max-md:hidden">Действует </span
              >{{
                plan
                  ? `Вы выбрали ${tariffLabel(plan.id)}`
                  : assignment
                    ? tariffLabel(assignment.tariffId)
                    : 'Сравнение тарифов'
              }}
            </h2>
            <p v-if="canCompare && assignment && !plan" class="mt-1">
              <span class="md:hidden">Это действующий тариф компании. </span>Telegram и VK
              используют общий лимит подключений.
            </p>
            <p v-else class="mt-1">
              {{
                assignment
                  ? plan
                    ? `Сейчас действует ${tariffLabel(assignment.tariffId)}. Изменения вступят в силу после подтверждения.`
                    : 'Это действующий тариф компании. Telegram и VK используют общий лимит подключений.'
                  : plan
                    ? 'Тариф ещё не назначен. Подтвердите выбор на шаге 2.'
                    : 'Сравните стоимость и доступные лимиты.'
              }}
            </p>
          </section>
          <section>
            <h2 class="font-semibold">
              {{ onboarding ? 'Стоимость и бесплатный доступ' : 'В закрытой бете — 0 ₽' }}
            </h2>
            <p v-if="onboarding">{{ freeAccessCopyOverride ?? freeAccessCopy(freeAccess) }}</p>
            <p class="mt-1">
              Будущие цены указаны за организацию в месяц. Платная подписка подключается только с
              отдельного согласия владельца.
            </p>
          </section>
          <section class="flex flex-col gap-2.5">
            <div v-for="item in catalog?.items ?? []" :key="item.id">
              <h2 class="font-semibold">
                {{ tariffLabel(item.id) }} · {{ price(item.monthlyPriceMinor) }} ₽/мес.
              </h2>
              <p>
                {{ item.locationLimit }}
                {{ plural(item.locationLimit, 'точка', 'точки', 'точек') }} · {{ item.seatLimit }}
                {{ plural(item.seatLimit, 'место', 'места', 'мест') }} · {{ item.sourceLimit }}
                {{ plural(item.sourceLimit, 'подключение', 'подключения', 'подключений') }}
              </p>
              <p class="text-[#556176]">
                <template v-if="typeof item.conversationThreshold === 'number'"
                  >{{ item.conversationThreshold.toLocaleString('ru-RU') }} диалогов ·</template
                >
                {{ item.messageThreshold.toLocaleString('ru-RU') }} сообщений в месяц
              </p>
            </div>
          </section>
          <section>
            <h2 class="font-semibold">Как считаются ресурсы</h2>
            <p class="mt-1">
              Места включают действующие приглашения. Telegram и VK используют общий лимит: одна
              связь Telegram и одна VK занимают два подключения.
            </p>
            <p class="mt-1">
              Объёмы диалогов и сообщений — контрольные. При превышении или статусе «Данных пока
              нет» переписки и обработка рисков продолжаются.
            </p>
          </section>
          <section>
            <h2 class="font-semibold">Во всех тарифах</h2>
            <p class="mt-1">
              Радар и AI-анализ переписок после подключения источника, рекомендации, учёт
              подтверждённых оплат клиентов и аналитика.
            </p>
            <p class="mt-1">
              Личные уведомления в Telegram не занимают место среди подключённых источников.
            </p>
          </section>
        </div>
        <footer class="flex shrink-0 justify-end gap-3">
          <UiButton variant="secondary" class="border-[#748298]!" @click="emit('close')"
            >Закрыть</UiButton
          >
          <UiButton v-if="canCompare" @click="emit('compare')">Назад к выбору тарифов</UiButton>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.tariff-help {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(640px, calc(100vw - 32px));
  height: min(900px, calc(100dvh - 64px));
}
.tariff-help > header {
  padding: 24px 32px 20px;
}
.tariff-help > header > h2 {
  font-size: 24px;
  line-height: 30px;
}
.tariff-help-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 0 32px;
  font-size: 15px;
  line-height: 22px;
}
.tariff-help > footer > button {
  min-width: 138px;
}
.tariff-help > footer {
  padding: 24px 32px 28px;
}
.tariff-help-contextual > footer {
  justify-content: space-between;
}
.tariff-help-contextual > footer > button {
  min-width: 92px;
  border-radius: 999px;
  padding-inline: 16px;
}
@media (min-width: 768px) and (max-width: 1023px) {
  .tariff-help {
    height: min(948px, calc(100dvh - 64px));
  }
}
@media (max-width: 767px) {
  .tariff-help {
    height: min(690px, calc(100dvh - 32px));
  }
  .tariff-help > header {
    padding: 10px 20px 12px;
  }
  .tariff-help > header > h2 {
    font-size: 22px;
  }
  .tariff-help-body {
    padding-inline: 20px;
  }
  .tariff-help > footer {
    padding: 20px 20px 32px;
  }
  .tariff-help > footer > button {
    width: 100%;
  }
}

@media (max-width: 767px) {
  .tariff-help-onboarding {
    inset: 0;
    width: 100%;
    height: 100dvh;
    border-radius: 0;
    transform: none;
    translate: none;
  }
  .tariff-help-onboarding > header {
    padding-top: max(16px, env(safe-area-inset-top));
    padding-bottom: 16px;
  }
  .tariff-help-onboarding > footer {
    padding: 16px 20px max(32px, env(safe-area-inset-bottom));
  }
  .tariff-help-onboarding > footer > button {
    min-width: 0;
    height: 40px;
    border-radius: 999px;
    padding-inline: 16px;
    font-size: 15px;
  }
  .tariff-help-onboarding > footer > button:not(:only-child) {
    width: auto;
  }
  .tariff-help-onboarding > footer > button + button {
    margin-left: auto;
  }
  .tariff-help-contextual > footer > button:first-child {
    border-color: transparent !important;
    color: var(--color-link);
  }
}
</style>
