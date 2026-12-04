<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { UiButton, UiErrorState, UiPageIntro, UiIcon } from '@/shared/ui'
import { isApiError } from '@/shared/api'
import { useSessionStore } from '@/entities/session'
import {
  fetchTariffCatalog,
  isOnboardingStepDone,
  onboardingTariffKeys,
  useOrganizationQuery,
} from '@/entities/organization'
import { useLocationsQuery } from '@/entities/location'
import { formatPriceRange, useServicesQuery, type ServiceCatalogItem } from '@/entities/service'
import { ServiceForm } from '@/features/services/manage-services'
import { ServiceImportDialog, useServiceImport } from '@/features/services/import-services'
import { TariffConditions } from '@/features/organization/select-tariff'
import { useOnboardingNavigation } from '../model/navigation'
import { useOnboardingState } from '../model/state'
import { useOnboardingTariffAction } from '../model/tariff-action'

const router = useRouter()
const session = useSessionStore()
const state = useOnboardingState()
const navigation = useOnboardingNavigation()
const serviceForm = useTemplateRef('serviceForm')
const saving = ref(false)
const checking = ref(false)
const contextVersion = ref(0)
const tariffInvoker = shallowRef<HTMLElement | null>(null)
const conditionsOpen = ref(false)
let mounted = true
let refreshAfterSubmit: 'saved' | 'tariff' | null = null

onBeforeUnmount(() => {
  mounted = false
})
onBeforeRouteLeave(() => !saving.value)

const tenant = computed(() => (session.can('service.manage') ? session.tenantId : null))
const organization = useOrganizationQuery(tenant)
const showImport = computed(() => Boolean(tenant.value) && session.role === 'OWNER')
const importContextKey = computed(() => String(contextVersion.value))
const confirmedTariff = computed(() => navigation?.facts.value?.tariff)
const canOpenConditions = computed(
  () =>
    Boolean(tenant.value && confirmedTariff.value?.assignment) && !saving.value && !checking.value,
)
const tariffCatalog = useQuery({
  queryKey: computed(() => onboardingTariffKeys.catalog(tenant.value ?? '')),
  queryFn: ({ queryKey: [, tenantId], signal }) => fetchTariffCatalog(tenantId, signal),
  enabled: computed(() => conditionsOpen.value && canOpenConditions.value),
})
useOnboardingTariffAction((invoker) => {
  if (!canOpenConditions.value) return
  tariffInvoker.value = invoker
  conditionsOpen.value = true
}, canOpenConditions)

const locations = useLocationsQuery(tenant)
const services = useServicesQuery(tenant)
const importFlow = useServiceImport({
  context: () =>
    showImport.value && tenant.value && session.user
      ? { userId: session.user.id, tenantId: tenant.value }
      : null,
  linkToResult: (id) =>
    router.resolve({ name: 'settings-services', query: { importResult: id } }).href,
  refreshCatalog: () => {
    void Promise.all([services.refetch(), readReadiness()])
  },
})
const loading = computed(() => services.isPending.value || locations.isPending.value)
const formUnavailable = computed(() => loading.value || locations.isError.value)
const active = computed(() => (services.data.value ?? []).filter((item) => item.active))
const catalogReady = computed(
  () => !loading.value && !services.isError.value && active.value.length > 0,
)
const canContinue = computed(
  () =>
    Boolean(tenant.value) &&
    catalogReady.value &&
    !saving.value &&
    !checking.value &&
    isOnboardingStepDone(navigation?.facts.value?.status ?? null, 'SERVICES'),
)

const pageSize = 4
const pageIndex = ref(0)
const lastPage = computed(() => Math.max(0, Math.ceil(active.value.length / pageSize) - 1))
const firstVisible = computed(() => pageIndex.value * pageSize)
const visibleServices = computed(() =>
  active.value.slice(firstVisible.value, firstVisible.value + pageSize),
)
watch(lastPage, (last) => {
  pageIndex.value = Math.min(pageIndex.value, last)
})
watch(
  () => [session.user?.id, session.tenantId, session.role],
  () => {
    contextVersion.value++
    pageIndex.value = 0
    conditionsOpen.value = false
    tariffInvoker.value = null
    saving.value = false
    checking.value = false
    refreshAfterSubmit = null
  },
  { flush: 'sync' },
)
const currentContext = (version: number) =>
  mounted && version === contextVersion.value && Boolean(tenant.value)
const formContextCurrent = computed(() => {
  const version = contextVersion.value
  return () => currentContext(version) && !checking.value
})
const locationName = (locationId: string | null) =>
  locationId
    ? (locations.data.value?.find((item) => item.id === locationId)?.name ?? 'Точка')
    : 'Все точки'

function onSaved(service: ServiceCatalogItem) {
  const index = active.value.findIndex((item) => item.id === service.id)
  if (index >= 0) pageIndex.value = Math.floor(index / pageSize)
  refreshAfterSubmit = 'saved'
}
function onFailed(error: unknown) {
  if (isApiError(error) && error.code === 'TARIFF_SELECTION_REQUIRED') {
    refreshAfterSubmit = 'tariff'
  }
}
function onBusy(busy: boolean, version?: number) {
  if (version === undefined || !currentContext(version)) return
  saving.value = busy
  if (busy || !refreshAfterSubmit) return
  const restoreFocus = refreshAfterSubmit === 'saved'
  refreshAfterSubmit = null
  void readReadiness().then(() => {
    if (restoreFocus && currentContext(version)) void serviceForm.value?.restoreFocus()
  })
}

async function readReadiness(continueAfterRead = false) {
  if (!navigation || checking.value || saving.value) return
  const version = contextVersion.value
  if (!currentContext(version)) return
  checking.value = true
  try {
    const facts = await navigation.refresh()
    if (
      continueAfterRead &&
      currentContext(version) &&
      catalogReady.value &&
      isOnboardingStepDone(facts?.status ?? null, 'SERVICES')
    ) {
      await router.push({ name: 'onboarding-channel' })
    }
  } finally {
    if (currentContext(version)) checking.value = false
  }
}
</script>

<template>
  <div class="services-page">
    <UiPageIntro
      wide
      class="mb-4! gap-1.5! md:mb-6! md:gap-2!"
      title="Добавьте основные услуги"
      description="Цены из каталога помогут оценить потенциальную выручку студии."
    />

    <div
      v-if="serviceForm?.wizardError"
      class="mb-4 flex items-center justify-between gap-3 rounded-field bg-danger-pale px-4 text-[15px] leading-[22px] font-medium text-danger-ink md:hidden"
    >
      <p class="py-3" role="status">{{ serviceForm.wizardError }}</p>
      <button
        type="button"
        class="min-h-11 shrink-0 rounded-field font-semibold text-link"
        @click="serviceForm.focusWizardError()"
      >
        К полю
      </button>
    </div>

    <section
      aria-labelledby="catalog-title"
      class="mb-4 rounded-[20px] border border-line bg-paper p-4 md:mb-6 md:rounded-card md:px-6 md:py-5"
    >
      <div
        v-if="loading"
        class="flex flex-col gap-3 pt-3 pb-5 md:flex-row md:items-center md:justify-between md:gap-4 md:pb-[17px]"
      >
        <h2 id="catalog-title" class="sr-only">Каталог услуг</h2>
        <div class="h-3 w-[210px] rounded-full bg-line md:w-[82px]" aria-hidden="true" />
        <div
          class="h-3 w-[322px] max-w-full rounded-full bg-line md:mr-28 md:w-[238px]"
          aria-hidden="true"
        />
        <div class="h-3 w-[216px] rounded-full bg-line md:hidden" aria-hidden="true" />
      </div>
      <div v-else class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 md:mb-3">
        <div class="min-w-0 flex-1">
          <h2
            id="catalog-title"
            :class="[
              'leading-[26px] wrap-anywhere text-ink',
              active.length
                ? 'text-xl font-semibold'
                : 'text-base font-medium md:text-xl md:font-semibold',
            ]"
          >
            Каталог {{ organization.data.value?.name ?? 'услуг' }}
          </h2>
          <p
            v-if="!services.isError.value && lastPage > 0"
            class="text-[15px] leading-[22px] md:sr-only"
            aria-live="polite"
          >
            {{ firstVisible + 1 }}–{{ firstVisible + visibleServices.length }} из
            {{ active.length }}
          </p>
        </div>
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
          :disabled="saving || checking"
          @file-selected="importFlow.preview"
          @select="importFlow.select"
          @confirm="importFlow.confirm"
          @retry-preview="importFlow.retryPreview"
          @recover="importFlow.recover()"
          @show-replacement="importFlow.showReplacement"
          @copy-result-link="importFlow.copyResultLink"
          @start-new="importFlow.startNew"
        />
        <div
          v-if="!services.isError.value && lastPage > 0"
          class="ml-auto flex shrink-0 items-center gap-1"
        >
          <span class="mr-3 hidden text-[15px] leading-[22px] md:inline" aria-hidden="true">
            {{ firstVisible + 1 }}–{{ firstVisible + visibleServices.length }} из
            {{ active.length }}
          </span>
          <UiButton
            variant="secondary"
            class="h-11! w-11! rounded-full! px-0! disabled:border-transparent! disabled:bg-panel! disabled:text-muted! disabled:opacity-100! lg:h-10! lg:w-10!"
            aria-label="Предыдущие услуги"
            aria-controls="onboarding-catalog-services"
            :disabled="pageIndex === 0"
            @click="pageIndex--"
            ><UiIcon name="expand-more" class="size-5 rotate-90"
          /></UiButton>
          <UiButton
            variant="secondary"
            class="h-11! w-11! rounded-full! px-0! disabled:border-transparent! disabled:bg-panel! disabled:text-muted! disabled:opacity-100! lg:h-10! lg:w-10!"
            aria-label="Следующие услуги"
            aria-controls="onboarding-catalog-services"
            :disabled="pageIndex === lastPage"
            @click="pageIndex++"
            ><UiIcon name="expand-more" class="size-5 -rotate-90"
          /></UiButton>
        </div>
      </div>
      <div
        v-if="!loading && !services.isError.value && active.length"
        class="hidden grid-cols-[minmax(0,410fr)_minmax(0,160fr)_minmax(0,222fr)] border-b border-line pb-1 text-[15px] leading-[22px] md:grid"
        aria-hidden="true"
      >
        <span>Услуга</span><span>Точка</span><span class="text-right">Цена</span>
      </div>
      <div
        v-if="loading"
        class="flex flex-col gap-3 border-t border-hairline py-4 md:flex-row md:items-center md:justify-between"
        role="status"
        aria-label="Загрузка услуг"
      >
        <div class="h-3 w-[210px] rounded-full bg-line md:w-[292px]" />
        <div class="h-3 w-[210px] rounded-full bg-line md:w-[108px]" />
        <div class="h-3 w-[210px] rounded-full bg-line md:mr-6 md:w-[50px]" />
      </div>
      <UiErrorState
        v-else-if="services.isError.value"
        :error="services.error.value"
        title="Не удалось загрузить услуги"
        @retry="services.refetch()"
      />
      <ul
        v-else-if="active.length"
        id="onboarding-catalog-services"
        class="border-t border-line md:border-0"
        aria-label="Добавленные услуги"
      >
        <li
          v-for="service in visibleServices"
          :key="service.id"
          class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-line py-2 first:border-t-0 last:pb-0 md:mt-1 md:min-h-[30px] md:grid-cols-[minmax(0,410fr)_minmax(0,160fr)_minmax(0,222fr)] md:items-center md:gap-0 md:border-0 md:py-0"
        >
          <span
            class="col-span-2 text-base leading-[22px] font-semibold wrap-anywhere text-ink md:col-span-1 md:pr-3 md:font-medium"
          >
            {{ service.name }}
          </span>
          <span class="text-[15px] leading-[22px] wrap-anywhere text-ink md:pr-3">
            <span class="md:hidden">Точка · </span>{{ locationName(service.locationId) }}
          </span>
          <span class="text-right text-base leading-[22px] font-semibold text-ink tabular-nums">
            {{ formatPriceRange(service.priceFrom, service.priceTo, service.currency) }}
          </span>
        </li>
      </ul>
      <p v-else class="text-[15px] leading-[22px] text-ink">
        {{
          showImport
            ? 'Услуг пока нет. Загрузите прайс или добавьте услугу вручную.'
            : 'Услуг пока нет. Добавьте первую услугу в форме ниже.'
        }}
      </p>
    </section>

    <ServiceForm
      :key="`${contextVersion}:${formUnavailable}`"
      ref="serviceForm"
      wizard
      :tenant-id="tenant ?? ''"
      :service="null"
      :locations="locations.data.value ?? []"
      :default-currency="organization.data.value?.defaultCurrency ?? 'RUB'"
      :draft="state?.service.value"
      :wizard-unavailable="formUnavailable"
      :wizard-empty-catalog="!loading && !services.isError.value && !active.length"
      :wizard-context-current="formContextCurrent"
      :operation-key="contextVersion"
      @draft="state && (state.service.value = $event)"
      @busy="onBusy"
      @saved="onSaved"
      @failed="onFailed"
    >
      <template #wizard-heading>
        <h2 id="new-service-title" class="text-xl leading-[26px] font-semibold text-ink">
          Новая услуга
        </h2>
      </template>
      <template #wizard-placeholder>
        <div v-if="loading" class="flex flex-col gap-4" aria-hidden="true">
          <div class="grid gap-4 md:grid-cols-[minmax(0,480fr)_minmax(0,280fr)]">
            <div v-for="field in 2" :key="field" class="flex flex-col gap-2.5">
              <div class="h-3 w-[120px] rounded-full bg-line" />
              <div class="h-input rounded-field bg-line" />
            </div>
          </div>
          <div class="grid gap-4 md:grid-cols-[minmax(0,240fr)_minmax(0,240fr)_minmax(0,280fr)]">
            <div v-for="field in 3" :key="field" class="flex flex-col gap-2.5">
              <div class="h-3 w-16 rounded-full bg-line" />
              <div class="h-input rounded-field bg-line" />
            </div>
          </div>
        </div>
        <UiErrorState
          v-else
          :error="locations.error.value"
          title="Не удалось загрузить точки"
          @retry="locations.refetch()"
        />
      </template>
      <template #wizard-actions>
        <div
          class="onboarding-actions flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
        >
          <p class="text-sm leading-[22px] font-medium text-secondary max-md:hidden">
            Далее: Источник сообщений
          </p>
          <div class="flex w-full items-center justify-end gap-3 md:w-auto">
            <UiButton
              variant="secondary"
              :disabled="saving"
              class="max-md:hidden md:w-[92px]"
              @click="router.push({ name: 'onboarding-location' })"
              >Назад</UiButton
            >
            <div
              v-if="loading"
              class="flex h-input w-full items-center justify-center rounded-button bg-panel px-3 text-field font-semibold text-ink md:w-[165px]"
            >
              Продолжить
            </div>
            <UiButton
              v-else
              :disabled="!canContinue"
              :loading="checking"
              class="w-full px-3! disabled:bg-panel! disabled:text-ink! disabled:opacity-100! md:w-[165px]"
              @click="canContinue && readReadiness(true)"
              >Продолжить<UiIcon name="arrow-forward" class="size-5"
            /></UiButton>
          </div>
        </div>
      </template>
    </ServiceForm>
    <TariffConditions
      :open="conditionsOpen && canOpenConditions"
      :invoker="tariffInvoker"
      :assignment="confirmedTariff?.assignment ?? null"
      :free-access="confirmedTariff?.freeAccess"
      :catalog="tariffCatalog.data.value"
      :organization-name="organization.data.value?.name"
      @close="conditionsOpen = false"
    />
  </div>
</template>
