<script setup lang="ts">
/**
 * Список переписок с поиском и переключателем «С риском».
 *
 * Поиск и фильтр выполняет сервер по всему набору организации; ввод
 * откладывается, чтобы не слать запрос на каждую букву. Страницы подгружаются
 * по курсору, порядок серверный. Пустой результат с фильтрами отличается от
 * пустой организации: первый предлагает сбросить фильтры.
 */
import { computed, onScopeDispose, ref, toRef, watch } from 'vue'
import {
  UiAlert,
  UiButton,
  UiCard,
  UiEmptyState,
  UiErrorState,
  UiInput,
  UiSkeleton,
} from '@/shared/ui'
import {
  SEARCH_MAX_LENGTH,
  toConversationRow,
  useConversationsQuery,
  type ConversationFilters,
} from '@/entities/conversation'
import ConversationRow from './ConversationRow.vue'
import searchIcon from './assets/search.svg?no-inline'
import { useLocationsQuery } from '@/entities/location'

const props = defineProps<{
  tenantId: string
  filters: ConversationFilters
  selectedId: string | null
  timeZone: string
}>()
const emit = defineEmits<{ 'update:filters': [filters: ConversationFilters] }>()

const query = useConversationsQuery(toRef(props, 'tenantId'), toRef(props, 'filters'))

const locations = useLocationsQuery(toRef(props, 'tenantId'))
const locationNames = computed(() =>
  Object.fromEntries((locations.data.value ?? []).map((item) => [item.id, item.name])),
)
const rows = computed(() =>
  (query.data.value?.pages ?? []).flatMap((page) => page.items.map(toConversationRow)),
)
const hasFilters = computed(() => Boolean(props.filters.search || props.filters.withRisk))

/** Локальное значение поля поиска; в фильтры уходит с задержкой. */
const searchInput = ref(props.filters.search ?? '')
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => props.filters.search,
  (value) => {
    if ((value ?? '') !== searchInput.value) searchInput.value = value ?? ''
  },
)
watch(searchInput, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    const trimmed = value.trim().slice(0, SEARCH_MAX_LENGTH)
    if (trimmed !== (props.filters.search ?? '')) {
      emit('update:filters', { ...props.filters, search: trimmed || undefined })
    }
  }, 300)
})
onScopeDispose(() => {
  if (searchTimer !== null) clearTimeout(searchTimer)
})

function setWithRisk(value: boolean): void {
  emit('update:filters', { ...props.filters, withRisk: value || undefined })
}

function resetFilters(): void {
  searchInput.value = ''
  emit('update:filters', {})
}

const now = ref(new Date())
const timer = setInterval(() => {
  now.value = new Date()
}, 60_000)
onScopeDispose(() => clearInterval(timer))
</script>

<template>
  <UiCard
    as="section"
    aria-labelledby="conversation-list-title"
    :padded="false"
    class="conversation-list"
  >
    <h2 id="conversation-list-title" class="sr-only">Список переписок</h2>
    <label class="flex flex-col gap-1.5 text-sm font-medium text-ink">
      Поиск диалогов
      <span class="conversation-search"
        ><span class="conversation-search-icon"><img :src="searchIcon" alt="" /></span
        ><UiInput
          v-model="searchInput"
          type="search"
          name="search"
          placeholder="Имя, телефон или почта"
          aria-label="Поиск диалогов по имени, телефону или почте"
          autocomplete="off"
          :maxlength="SEARCH_MAX_LENGTH"
      /></span>
    </label>
    <div class="conversation-segment" role="group" aria-label="Фильтр по рискам">
      <button type="button" :aria-pressed="!filters.withRisk" @click="setWithRisk(false)">
        Все диалоги
      </button>
      <button type="button" :aria-pressed="Boolean(filters.withRisk)" @click="setWithRisk(true)">
        С риском
      </button>
    </div>
    <div class="conversation-scroll">
      <UiAlert
        v-if="query.isError.value && rows.length"
        tone="warning"
        title="Не удалось обновить список"
      >
        Показан последний успешный снимок.
      </UiAlert>

      <div
        v-if="query.isPending.value"
        role="status"
        aria-label="Загрузка переписок"
        class="flex flex-col gap-3"
      >
        <UiSkeleton v-for="index in 5" :key="index" class="h-16 w-full" />
      </div>
      <UiErrorState
        v-else-if="query.isError.value && !rows.length"
        :error="query.error.value"
        title="Не удалось загрузить переписки"
        @retry="query.refetch()"
      />
      <UiEmptyState
        v-else-if="!rows.length && hasFilters"
        title="Ничего не найдено"
        description="По этим условиям переписок нет. Измените запрос или сбросьте фильтры."
      >
        <template #actions>
          <UiButton variant="secondary" size="sm" @click="resetFilters">Сбросить фильтры</UiButton>
        </template>
      </UiEmptyState>
      <UiEmptyState
        v-else-if="!rows.length"
        title="Переписок пока нет"
        description="Как только подключённый канал получит первое сообщение, диалог появится здесь."
      />
      <template v-else>
        <ul class="flex flex-col gap-1" aria-label="Список диалогов">
          <ConversationRow
            v-for="row in rows"
            :key="row.id"
            :row="row"
            :location-names="locationNames"
            :time-zone="timeZone"
            :now="now"
            :selected="row.id === selectedId"
          />
        </ul>
        <div class="conversation-list-footer flex justify-center pt-1">
          <UiButton
            v-if="query.hasNextPage.value"
            variant="secondary"
            size="sm"
            :loading="query.isFetchingNextPage.value"
            @click="query.fetchNextPage()"
          >
            Показать ещё
          </UiButton>
          <p v-else class="text-xs text-muted">Это все переписки по выбранным условиям.</p>
        </div>
        <UiAlert
          v-if="query.isFetchNextPageError.value"
          tone="danger"
          title="Не удалось загрузить страницу"
        >
          Повторите попытку: уже загруженные переписки на месте.
        </UiAlert>
      </template>
    </div>
  </UiCard>
</template>

<style scoped>
.conversation-list {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  padding: 14px 12px;
  border: 1px solid var(--color-line);
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0e;
  overflow: hidden;
}
.conversation-list > label {
  flex-shrink: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 400;
}
.conversation-list :deep(input[type='search']) {
  height: 46px;
  font-size: 15px;
  line-height: 22px;
  border-color: #748298;
  padding-left: 40px;
}
.conversation-search {
  position: relative;
  display: block;
}
.conversation-search-icon {
  position: absolute;
  left: 12px;
  top: 13px;
  display: flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.conversation-segment {
  display: flex;
  flex-shrink: 0;
  gap: 4px;
  padding: 4px;
  border-radius: 20px;
  background: var(--color-panel);
}
.conversation-segment button {
  flex: 1;
  min-width: 0;
  min-height: 32px;
  border-radius: 16px;
  color: var(--color-ink);
  font-size: 15px;
  line-height: 22px;
}
.conversation-segment button[aria-pressed='true'] {
  background: white;
  box-shadow: 0 2px 8px #3c587d0f;
}
.conversation-segment button:focus-visible {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
}
.conversation-scroll {
  /* Keep the rows’ visually hidden risk labels inside the scroll area. */
  position: relative;
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.conversation-list-footer {
  margin-top: auto;
  flex-shrink: 0;
}
@media (min-width: 1024px) {
  .conversation-list {
    padding: 16px;
    gap: 14px;
  }
}
@media (max-width: 767px) {
  .conversation-list {
    min-height: calc(100dvh - 270px);
  }
}
</style>
