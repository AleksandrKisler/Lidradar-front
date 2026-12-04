<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { UiAlert, UiButton, UiErrorState, UiGlyph, UiSkeleton, UiTooltip } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import { useLocationsQuery } from '@/entities/location'
import { formatPriceRange, useServicesQuery, type ServiceCatalogItem } from '@/entities/service'
import { ServiceFormDialog, ServiceStatusButton } from '@/features/services/manage-services'
import { ServiceImportDialog, useServiceImport } from '@/features/services/import-services'
import SettingsPageHead from './SettingsPageHead.vue'
import SettingsServiceName from './SettingsServiceName.vue'

type Filter = 'all' | 'active' | 'inactive'
const session = useSessionStore()
const tenantId = computed(() => session.tenantId ?? '')
const showImport = computed(
  () => Boolean(tenantId.value) && session.role === 'OWNER' && session.can('service.manage'),
)
const importContextKey = computed(() =>
  JSON.stringify([session.user?.id, tenantId.value, session.role]),
)
const organization = useOrganizationQuery(() => session.tenantId)
const locations = useLocationsQuery(() => session.tenantId)
const services = useServicesQuery(() => session.tenantId)
const route = useRoute()
const router = useRouter()
const importFlow = useServiceImport({
  context: () =>
    showImport.value && session.user ? { userId: session.user.id, tenantId: tenantId.value } : null,
  linkedId: () =>
    typeof route?.query?.importResult === 'string' ? route.query.importResult : null,
  linkToResult: (id) =>
    router.resolve({ name: 'settings-services', query: { importResult: id } }).href,
  clearLink: () => {
    if (!route.query.importResult) return
    const query = { ...route.query }
    delete query.importResult
    void router.replace({ query })
  },
  refreshCatalog: () => {
    void services.refetch()
  },
})
const filter = ref<Filter>('all')
const items = computed(() => services.data.value ?? [])
// The API sorts by activity and name. Keep the catalog's row order across refetches.
const serviceOrder = ref<string[]>([])
watch(
  [tenantId, services.data],
  ([currentTenant, data], [previousTenant]) => {
    const incomingIds = (data ?? []).map((item) => item.id)
    const incoming = new Set(incomingIds)
    const retained =
      currentTenant === previousTenant ? serviceOrder.value.filter((id) => incoming.has(id)) : []
    const retainedIds = new Set(retained)
    const insertBefore = new Map<string, string[]>()
    let newIds: string[] = []
    // Place new rows before their next known neighbor in the response.
    for (const id of incomingIds) {
      if (!retainedIds.has(id)) {
        newIds.push(id)
      } else if (newIds.length) {
        insertBefore.set(id, newIds)
        newIds = []
      }
    }
    serviceOrder.value = [
      ...retained.flatMap((id) => [...(insertBefore.get(id) ?? []), id]),
      ...newIds,
    ]
  },
  { immediate: true },
)
const known = computed(() => services.data.value !== undefined)
const counts = computed(() => ({
  all: items.value.length,
  active: items.value.filter((item) => item.active).length,
  inactive: items.value.filter((item) => !item.active).length,
}))
const visible = computed(() => {
  const matchingItems = new Map<string, ServiceCatalogItem>()
  for (const item of items.value) {
    if (filter.value === 'all' || (filter.value === 'active') === item.active) {
      matchingItems.set(item.id, item)
    }
  }
  return serviceOrder.value.flatMap((id) => {
    const item = matchingItems.get(id)
    return item ? [item] : []
  })
})
const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'active', label: 'Активные' },
  { key: 'inactive', label: 'Отключённые' },
]
const addButton = ref<InstanceType<typeof UiButton>>()
let mounted = true
onBeforeUnmount(() => {
  mounted = false
})
const locationName = (id: string | null) =>
  id ? (locations.data.value?.find((item) => item.id === id)?.name ?? 'Точка') : 'Все точки'
const price = (item: ServiceCatalogItem) =>
  formatPriceRange(item.priceFrom, item.priceTo, item.currency)
const dialogOpen = ref(false)
const editing = ref<ServiceCatalogItem | null>(null)
const unavailable = computed(() => !organization.data.value || !locations.data.value)
function openCreate(event: MouseEvent) {
  ;(event.currentTarget as HTMLElement).focus()
  editing.value = null
  dialogOpen.value = true
}
function retryData() {
  void organization.refetch()
  void locations.refetch()
}
function openEdit(item: ServiceCatalogItem, event: MouseEvent) {
  ;(event.currentTarget as HTMLElement).focus()
  editing.value = item
  dialogOpen.value = true
}
function returnFocusFor(expectedTenant: string) {
  return () => {
    if (!mounted || tenantId.value !== expectedTenant) return null
    const button = addButton.value?.$el
    return button instanceof HTMLButtonElement && !button.disabled ? button : null
  }
}
watch(tenantId, () => {
  filter.value = 'all'
  dialogOpen.value = false
  editing.value = null
})
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 pb-2 md:gap-5">
    <SettingsPageHead
      title="Услуги и цены"
      subtitle="По каталогу LidRadar распознаёт услугу в диалоге. Для оценки потенциальной выручки нужна точная цена."
    />
    <section class="service-catalog" aria-labelledby="services-title">
      <header class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3
          id="services-title"
          class="min-w-0 flex-1 text-xl leading-[26px] font-semibold wrap-anywhere text-ink"
        >
          Каталог услуг
        </h3>
        <ServiceImportDialog
          v-if="showImport"
          :key="importContextKey"
          v-model:open="importFlow.open.value"
          :context-key="importContextKey"
          :presentation="importFlow.presentation.value"
          :banner="importFlow.banner.value"
          :copied="importFlow.copied.value"
          :can-copy-result="Boolean(importFlow.resultLink.value)"
          :can-retry-preview="importFlow.canRetryPreview.value"
          :can-start-new="importFlow.canStartNew.value"
          :has-replacement="Boolean(importFlow.replacement.value)"
          :company-name="organization.data.value?.name"
          @file-selected="importFlow.preview"
          @select="importFlow.select"
          @confirm="importFlow.confirm"
          @retry-preview="importFlow.retryPreview"
          @recover="importFlow.recover()"
          @show-replacement="importFlow.showReplacement"
          @copy-result-link="importFlow.copyResultLink"
          @start-new="importFlow.startNew"
        />
        <UiButton
          ref="addButton"
          class="service-catalog-add w-full md:w-[195px]"
          :disabled="unavailable"
          @click="openCreate"
        >
          Добавить услугу
          <UiGlyph name="plus" class="size-5" />
        </UiButton>
      </header>
      <div class="service-filters" role="group" aria-label="Фильтр услуг">
        <button
          v-for="option in filters"
          :key="option.key"
          type="button"
          :class="['service-filter', `service-filter--${option.key}`]"
          :aria-pressed="filter === option.key"
          @click="filter = option.key"
        >
          {{ option.label }}{{ known ? ` · ${counts[option.key]}` : '' }}
        </button>
      </div>
      <div v-if="services.isPending.value" role="status" aria-label="Загрузка услуг">
        <UiSkeleton v-for="n in 3" :key="n" class="mt-2 h-12 w-full" />
      </div>
      <UiErrorState
        v-else-if="!known && services.isError.value"
        :error="services.error.value"
        title="Не удалось загрузить услуги"
        @retry="services.refetch()"
      />
      <template v-else>
        <UiAlert
          v-if="known && services.isError.value"
          tone="danger"
          title="Не удалось обновить услуги"
        >
          Предыдущие данные остаются на экране.
          <UiButton variant="plain" @click="services.refetch()">Повторить</UiButton>
        </UiAlert>
        <UiAlert
          v-if="unavailable && (organization.isError.value || locations.isError.value)"
          tone="danger"
          title="Не удалось загрузить данные компании"
        >
          Добавление станет доступно после загрузки данных.
          <UiButton variant="plain" @click="retryData">Повторить загрузку</UiButton>
        </UiAlert>
        <p v-if="!items.length" class="text-sm text-muted">
          Услуг пока нет. Добавьте первую: без каталога LidRadar не сможет оценить потенциальную
          выручку.
        </p>
        <p v-else-if="!visible.length" class="text-sm text-muted">В этом фильтре услуг нет.</p>
        <template v-else>
          <table class="service-table hidden lg:table">
            <caption class="sr-only">
              Услуги организации
            </caption>
            <colgroup>
              <col class="w-[26.32%]" />
              <col class="w-[13.68%]" />
              <col class="w-[16.98%]" />
              <col class="w-[14.43%]" />
              <col class="w-[12.45%]" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Название</th>
                <th scope="col">Точка</th>
                <th scope="col">Цена</th>
                <th scope="col">Состояние</th>
                <th scope="col" colspan="2">Действия</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in visible" :key="tenantId + item.id">
                <td><SettingsServiceName :name="item.name" /></td>
                <td>{{ locationName(item.locationId) }}</td>
                <td>{{ price(item) }}</td>
                <td>{{ item.active ? 'Активна' : 'Отключена' }}</td>
                <td>
                  <button
                    type="button"
                    class="service-edit"
                    :aria-label="`Изменить услугу «${item.name}»`"
                    @click="openEdit(item, $event)"
                  >
                    Изменить
                  </button>
                </td>
                <td>
                  <ServiceStatusButton
                    :tenant-id="tenantId"
                    :service="item"
                    :return-focus="returnFocusFor(tenantId)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <div class="lg:hidden">
            <article
              v-for="item in visible"
              :key="tenantId + item.id"
              :aria-label="item.name"
              class="service-row"
            >
              <h4 class="service-row-name"><SettingsServiceName :name="item.name" /></h4>
              <p class="service-row-location">
                {{ locationName(item.locationId) }}
                <span class="md:hidden"> · {{ item.active ? 'Активна' : 'Отключена' }}</span>
              </p>
              <p class="service-row-state hidden md:block">
                {{ item.active ? 'Активна' : 'Отключена' }}
              </p>
              <p class="service-row-price">{{ price(item) }}</p>
              <button
                type="button"
                class="service-edit service-row-edit"
                :aria-label="`Изменить услугу «${item.name}»`"
                @click="openEdit(item, $event)"
              >
                Изменить
              </button>
              <ServiceStatusButton
                class="service-row-switch"
                :tenant-id="tenantId"
                :service="item"
                :return-focus="returnFocusFor(tenantId)"
              />
            </article>
          </div>
        </template>
        <UiTooltip
          v-if="items.length"
          v-slot="{ describedBy }"
          above
          document-relative
          :width="358"
          text="История сохраняется. Отключённую услугу можно включить снова. Она не участвует в новых сопоставлениях, но остаётся в прежних диалогах и рисках. Пустая цена означает «Не указана», а не нулевую выручку."
          class="self-start"
        >
          <button type="button" class="service-history" :aria-describedby="describedBy">
            Отключённая услуга остаётся в истории диалогов и рисков. Для новых сопоставлений её
            можно включить снова.
          </button>
        </UiTooltip>
      </template>
    </section>
    <ServiceFormDialog
      v-model:open="dialogOpen"
      :tenant-id="tenantId"
      :service="editing"
      :locations="locations.data.value ?? []"
      :default-currency="organization.data.value?.defaultCurrency ?? 'RUB'"
    />
  </div>
</template>

<style scoped>
.service-catalog {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border-radius: 24px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px rgb(60 88 125 / 5%);
}

.service-catalog-add {
  flex-shrink: 0;
  border-radius: 20px;
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
}

.service-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
}

.service-filter {
  min-height: 44px;
  border: 1px solid transparent;
  border-radius: 12px;
  padding-inline: 12px;
  color: var(--color-ink);
  font-size: 16px;
  line-height: 22px;
  white-space: nowrap;
}

.service-filter[aria-pressed='true'] {
  border-color: var(--color-brand);
}

.service-filter:hover,
.service-edit:hover {
  background: var(--color-action-pale);
}

.service-filter--all {
  min-width: 91px;
}

.service-filter--active {
  min-width: 136px;
}

.service-filter--inactive {
  min-width: 161px;
}

.service-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  color: var(--color-ink);
  font-size: 15px;
  line-height: 22px;
  text-align: left;
}

.service-table th {
  padding: 8px 10px;
  background: #eaf1fd;
  font-weight: 600;
}

.service-table th:first-child {
  border-radius: 8px 0 0 8px;
}

.service-table th:last-child {
  border-radius: 0 8px 8px 0;
}

.service-table td {
  padding: 7px 10px;
  overflow-wrap: anywhere;
}

.service-table tbody tr + tr td,
.service-row + .service-row {
  border-top: 1px solid var(--color-line);
}

.service-edit {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  border-radius: 10px;
  padding-inline: 16px;
  color: var(--color-link);
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
  white-space: nowrap;
}

.service-row {
  display: grid;
  grid-template:
    'name switch' auto
    'location location' auto
    'price edit' auto
    / minmax(0, 1fr) 110px;
  align-items: center;
  gap: 2px 8px;
  padding-block: 12px;
}

.service-row:first-child {
  padding-top: 6px;
}

.service-row:last-child {
  padding-bottom: 6px;
}

.service-row-name {
  grid-area: name;
}

.service-row-location,
.service-row-state,
.service-history {
  color: #495b72;
  font-size: 15px;
  line-height: 22px;
  overflow-wrap: anywhere;
}

.service-row-location {
  grid-area: location;
}

.service-row-state {
  grid-area: state;
}

.service-row-price {
  grid-area: price;
  color: var(--color-ink);
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
  overflow-wrap: anywhere;
}

.service-row-edit {
  grid-area: edit;
}

.service-row-switch {
  grid-area: switch;
  justify-self: end;
}

.service-history {
  min-height: 44px;
  border-radius: 4px;
  text-align: left;
}

@media (width < 768px) {
  .service-filters {
    max-width: 250px;
  }
}

@media (width >= 768px) {
  .service-catalog {
    gap: 16px;
    padding: 22px;
  }
}

@media (768px <= width < 1024px) {
  .service-row {
    grid-template:
      'name price edit switch' auto
      'location state edit switch' auto
      / minmax(0, 1fr) minmax(0, 145px) 112px 52px;
    align-items: center;
    row-gap: 1px;
    column-gap: 14px;
    padding-block: 12.5px;
  }

  .service-row:first-child {
    padding-top: 6.5px;
  }

  .service-row:last-child {
    padding-bottom: 6.5px;
  }
}

@media (width >= 1024px) {
  .service-catalog {
    padding: 24px;
  }

  .service-filter {
    min-height: 40px;
    font-size: 15px;
  }

  .service-edit {
    min-height: 40px;
    padding-inline: clamp(0px, 5vw - 56px, 16px);
  }

  .service-history {
    min-height: 0;
    color: var(--color-ink);
  }
}
</style>
