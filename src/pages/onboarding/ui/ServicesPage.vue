<script setup lang="ts">
/**
 * Шаг 3 по макету «Услуги и цены» (Figma 477:8201 и состояния): услуги и цены. Каждая услуга создаётся отдельным запросом:
 * успешные строки остаются, даже если следующая не принята. Минимум одна
 * услуга — цель продукта, но сервер шаг не блокирует.
 */
import { computed, ref } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { UiButton, UiErrorState, UiPageIntro, UiIcon } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { useOrganizationQuery } from '@/entities/organization'
import { useLocationsQuery } from '@/entities/location'
import { formatPriceRange, useServicesQuery } from '@/entities/service'
import { ServiceForm } from '@/features/manage-services'
import { useOnboardingState } from '../model/state'

const router = useRouter()
const session = useSessionStore()
const state = useOnboardingState()
const saving = ref(false)
onBeforeRouteLeave(() => !saving.value)
const tenantId = computed(() => session.tenantId ?? '')
const organization = useOrganizationQuery(() => session.tenantId)
const locations = useLocationsQuery(() => session.tenantId)
const services = useServicesQuery(() => session.tenantId)

/** Пока не пришли услуги и точки, показывается каркас: без списка точек услугу нельзя привязать к нужной. */
const loading = computed(() => services.isPending.value || locations.isPending.value)
const active = computed(() => (services.data.value ?? []).filter((item) => item.active))
const locationName = (locationId: string | null) =>
  locationId
    ? (locations.data.value?.find((item) => item.id === locationId)?.name ?? 'Точка')
    : 'Все точки'
</script>

<template>
  <div class="services-page">
    <UiPageIntro
      wide
      class="mb-4! gap-1.5! md:mb-6! md:gap-2!"
      title="Добавьте основные услуги"
      description="Цены из каталога помогут оценить потенциальную выручку студии."
    />

    <section
      aria-labelledby="catalog-title"
      class="rounded-[20px] border border-line bg-paper p-4 md:rounded-card md:px-6 md:py-5"
    >
      <div
        v-if="loading"
        class="flex flex-col gap-3 pt-3 pb-5 md:flex-row md:items-center md:justify-between md:gap-4 md:pb-[17px]"
        aria-hidden="true"
      >
        <div class="h-3 w-[210px] rounded-full bg-line md:w-[82px]" />
        <div class="h-3 w-[322px] max-w-full rounded-full bg-line md:mr-28 md:w-[238px]" />
        <div class="h-3 w-[216px] rounded-full bg-line md:hidden" />
      </div>
      <div v-else class="mb-2 md:mb-3">
        <h2 id="catalog-title" class="text-xl leading-[26px] font-semibold text-ink">
          Каталог {{ organization.data.value?.name ?? 'услуг' }}
        </h2>
      </div>
      <div
        v-if="!loading && !services.isError.value"
        class="hidden grid-cols-[minmax(0,410fr)_minmax(0,160fr)_minmax(0,222fr)] border-b border-line pb-2 text-[15px] leading-[22px] md:grid"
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
        class="mb-4"
        :error="services.error.value"
        title="Не удалось загрузить услуги"
        @retry="services.refetch()"
      />
      <ul
        v-else-if="active.length"
        class="border-t border-hairline md:border-0"
        aria-label="Добавленные услуги"
      >
        <li
          v-for="service in active"
          :key="service.id"
          class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-hairline py-1 first:border-t-0 md:mt-2 md:min-h-[30px] md:grid-cols-[minmax(0,410fr)_minmax(0,160fr)_minmax(0,222fr)] md:items-center md:gap-0 md:py-0"
        >
          <span
            class="col-span-2 text-base leading-[22px] font-medium break-words text-ink md:col-span-1"
            >{{ service.name }}</span
          >
          <span class="text-sm leading-5 text-secondary"
            ><span class="md:hidden">Точка · </span>{{ locationName(service.locationId) }}</span
          >
          <span class="text-right text-base leading-[22px] font-semibold text-ink tabular-nums">
            {{ formatPriceRange(service.priceFrom, service.priceTo, service.currency) }}
          </span>
        </li>
      </ul>
      <p v-else class="border-t border-hairline py-4 text-sm leading-5 text-secondary">
        Услуг пока нет.
      </p>
    </section>

    <section
      aria-labelledby="new-service-title"
      class="mt-4 rounded-[20px] border border-line bg-paper p-4 md:mt-6 md:rounded-card md:px-6 md:py-5"
    >
      <div
        v-if="loading"
        class="mb-3 flex flex-col gap-2.5 md:mb-5 md:flex-row md:items-center md:justify-between md:gap-4"
        aria-hidden="true"
      >
        <div class="h-3 w-[120px] rounded-full bg-line md:w-[98px]" />
        <div class="h-3 w-40 rounded-full bg-line md:mr-[61px] md:w-[130px]" />
      </div>
      <div v-else class="mb-4">
        <h2 id="new-service-title" class="text-xl leading-[26px] font-semibold text-ink">
          Новая услуга
        </h2>
      </div>
      <div v-if="loading" class="flex flex-col gap-4" aria-hidden="true">
        <div class="grid gap-4 md:grid-cols-[420px_minmax(0,1fr)]">
          <div class="flex flex-col gap-2.5">
            <div class="h-3 w-[120px] rounded-full bg-line" />
            <div class="h-[46px] rounded-field bg-line" />
          </div>
          <div class="flex flex-col gap-2.5">
            <div class="h-3 w-20 rounded-full bg-line" />
            <div class="h-[46px] rounded-field bg-line" />
          </div>
        </div>
        <div class="grid gap-4 md:grid-cols-[172px_172px_minmax(0,1fr)]">
          <div
            v-for="width in ['w-16', 'w-16', 'w-[68px]']"
            :key="width"
            class="flex flex-col gap-2.5"
          >
            <div :class="['h-3 rounded-full bg-line', width]" />
            <div class="h-[46px] rounded-field bg-line" />
          </div>
        </div>
        <div class="-mt-2 h-3 w-[484px] max-w-full rounded-full bg-line" />
        <div class="flex justify-end gap-4">
          <div class="h-[46px] w-28 rounded-button bg-line" />
          <div class="h-[46px] w-48 rounded-button bg-line" />
        </div>
      </div>
      <ServiceForm
        v-else
        :key="tenantId"
        wizard
        :tenant-id="tenantId"
        :service="null"
        :locations="locations.data.value ?? []"
        :default-currency="organization.data.value?.defaultCurrency ?? 'RUB'"
        :draft="state?.service.value"
        @draft="state && (state.service.value = $event)"
        @busy="saving = $event"
      />
    </section>

    <div
      class="onboarding-actions mt-8 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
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
          class="flex h-input w-full items-center justify-center rounded-button bg-panel px-3 text-field font-semibold text-ink md:w-[149px]"
        >
          Продолжить
        </div>
        <UiButton
          v-else
          :disabled="saving"
          class="w-full px-3! md:w-auto"
          @click="router.push({ name: 'onboarding-channel' })"
          >Продолжить<UiIcon name="arrow-forward" class="size-5"
        /></UiButton>
      </div>
    </div>
  </div>
</template>
