<script setup lang="ts">
/**
 * Список рабочих пространств для явного выбора (Figma «Рабочие пространства»). Принимает только
 * идентификаторы из `/auth/me`; длинные названия переносятся. Пока пространство открывается, список
 * заблокирован и объявляет «Открываем пространство…»; при неудаче остаётся список и «Повторить».
 */
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { UiButton, UiIcon, UiSpinner } from '@/shared/ui'
import { roleLabel, useSessionStore } from '@/entities/session'
import { useSwitchWorkspace } from '../model/use-switch-workspace'

const props = defineProps<{
  /** Первичная загрузка: каркас карточки без данных. */
  loading?: boolean | undefined
  /** Переход после выбора (например, на Radar); отказ считается неудачей открытия. */
  open?: ((tenantId: string) => Promise<unknown>) | undefined
  /** Перезагрузка страницы для повтора: модуль, который не загрузился, браузер повторно не запрашивает. */
  reload?: (() => void) | undefined
}>()
const emit = defineEmits<{ selected: [tenantId: string] }>()

const session = useSessionStore()
const { switchTo } = useSwitchWorkspace()
const pendingId = ref<string | null>(null)
const visibleMemberships = computed(() => {
  if (!pendingId.value) return session.memberships
  return session.memberships.filter(
    (item) => item.tenantId === (session.tenantId ?? pendingId.value),
  )
})

function organizationInitial(name: string): string {
  const initial = name.match(/[«“"]([\p{L}\p{N}])/u)?.[1] ?? Array.from(name.trim())[0]
  return initial?.toLocaleUpperCase('ru') ?? ''
}
const retryButton = useTemplateRef<{ $el: HTMLElement }>('retryButton')
const failedId = ref<string | null>(null)
/** Не открылась страница после выбора (`page`) либо выбранное пространство больше не в списке (`membership`). */
const failedKind = ref<'page' | 'membership'>('page')

async function choose(tenantId: string): Promise<void> {
  if (pendingId.value) return
  pendingId.value = tenantId
  failedId.value = null
  try {
    if (!(await switchTo(tenantId))) {
      failedId.value = tenantId
      failedKind.value = 'membership'
      return
    }
    await props.open?.(tenantId)
    emit('selected', tenantId)
  } catch {
    failedId.value = tenantId
    failedKind.value = 'page'
  } finally {
    pendingId.value = null
  }
  // Заблокированная кнопка выбора потеряла фокус: он переходит к «Повторить».
  if (failedId.value) {
    await nextTick()
    retryButton.value?.$el.focus()
  }
}

/**
 * Повтор. Страница не загрузилась — загружается заново целиком (выбор уже запомнен). Пространство
 * не нашлось — членства перечитываются: оно могло исчезнуть, и тогда выбор делается заново.
 */
async function retry(): Promise<void> {
  const id = failedId.value
  if (!id || pendingId.value) return
  if (failedKind.value === 'page') {
    ;(props.reload ?? (() => window.location.reload()))()
    return
  }
  pendingId.value = id
  try {
    await session.refresh()
  } catch {
    // Состояние сессии покажет повторная попытка выбора.
  } finally {
    pendingId.value = null
  }
  await choose(id)
}
</script>

<template>
  <div
    v-if="loading"
    class="flex min-h-[72px] items-center gap-3 md:min-h-[88px] md:rounded-card md:border md:border-line md:bg-paper md:px-5"
    role="status"
    aria-label="Загрузка списка рабочих пространств"
  >
    <div class="size-10 shrink-0 rounded-full bg-line" />
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <div class="h-4 w-full max-w-44 rounded-full bg-line" />
      <div class="h-3 w-3/5 max-w-24 rounded-full bg-line" />
    </div>
    <div class="h-7 w-[30%] max-w-[100px] shrink-0 rounded-full bg-line" />
  </div>
  <template v-else>
    <ul
      class="divide-y divide-line md:rounded-card md:border md:border-line md:bg-paper"
      aria-label="Рабочие пространства"
    >
      <li v-for="item in visibleMemberships" :key="item.tenantId">
        <button
          type="button"
          class="flex min-h-[80px] w-full items-center gap-3 text-left hover:bg-action-pale focus-visible:outline-offset-[-2px] disabled:cursor-wait disabled:hover:bg-transparent md:min-h-[86px] md:px-5"
          :aria-current="item.tenantId === session.tenantId ? 'true' : undefined"
          :disabled="pendingId !== null"
          @click="choose(item.tenantId)"
        >
          <span
            aria-hidden="true"
            class="grid size-10 shrink-0 place-items-center rounded-xl text-[18px] font-semibold"
            :class="
              item.tenantId === session.tenantId
                ? 'bg-info-pale text-link'
                : 'bg-panel text-secondary'
            "
          >
            {{ organizationInitial(item.organizationName) }}
          </span>
          <span class="min-w-0 flex-1">
            <span
              class="block text-[15px] leading-[22px] font-semibold wrap-break-word text-ink md:text-[20px] md:leading-7"
              >{{ item.organizationName }}</span
            >
            <span class="block text-[15px] leading-[22px] text-secondary">{{
              roleLabel(item.role)
            }}</span>
          </span>
          <span
            v-if="item.tenantId === session.tenantId"
            class="flex shrink-0 items-center gap-1.5 rounded-full bg-info-pale px-2.5 py-0.5 text-[14px] leading-5 font-semibold text-link"
          >
            <UiIcon name="check" class="size-4" />
            Текущее
          </span>
          <UiIcon v-else name="arrow-forward" class="size-5 shrink-0 text-ink" />
        </button>
      </li>
    </ul>
    <!-- Живая область смонтирована всегда: читалка объявляет появление текста, а не новый элемент. -->
    <p
      role="status"
      :class="
        pendingId
          ? 'mt-4 flex min-h-[46px] items-center gap-3 text-sm leading-5 text-secondary'
          : 'sr-only'
      "
    >
      <template v-if="pendingId"
        ><UiSpinner class="size-4 text-brand" />Открываем пространство…</template
      >
    </p>
    <div
      v-if="failedId && !pendingId"
      class="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:gap-4"
    >
      <UiButton ref="retryButton" class="md:w-[180px]" @click="retry">Повторить</UiButton>
      <p
        class="flex items-center gap-2.5 text-sm leading-5 font-medium text-danger-ink"
        role="alert"
      >
        <UiIcon name="error" class="size-5 shrink-0" />Не удалось загрузить пространства
      </p>
    </div>
  </template>
</template>
