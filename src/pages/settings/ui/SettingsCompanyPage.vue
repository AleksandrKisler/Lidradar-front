<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { UiAlert, UiButton, UiErrorState, UiGlyph, UiSheetDialog, UiSkeleton } from '@/shared/ui'
import { isApiError } from '@/shared/api'
import { useSessionStore } from '@/entities/session'
import {
  getTariffQuota,
  timeZoneLabel,
  useOrganizationQuery,
  useOnboardingTariff,
  tariffLabel,
} from '@/entities/organization'
import { WEEKDAYS, useLocationsQuery, type Location } from '@/entities/location'
import { OrganizationForm } from '@/features/edit-organization'
import { LocationFormDialog } from '@/features/manage-locations'
import { BusinessHoursEditor } from '@/features/edit-business-hours'
import { useWorkspaceSwitchGuard } from '@/features/select-workspace'
import SettingsPageHead from './SettingsPageHead.vue'
import SettingsPointCard from './SettingsPointCard.vue'
import SettingsSaveStatus from './SettingsSaveStatus.vue'

const session = useSessionStore()
const tenantId = computed(() => session.tenantId ?? '')
const organization = useOrganizationQuery(() => session.tenantId)
const locations = useLocationsQuery(() => session.tenantId)
const { current: tariff } = useOnboardingTariff(() => session.tenantId, { catalog: false })
const quota = computed(() =>
  getTariffQuota(tariff.data.value, 'locations', {
    reading: tariff.isFetching.value,
    failed: tariff.isError.value,
  }),
)
const conflictPending = ref(false)
const tariffName = computed(() => {
  const tariffId = tariff.data.value?.assignment?.tariffId
  return tariffId ? tariffLabel(tariffId) : ''
})
const tariffUnassigned = computed(() => tariff.data.value?.assignment === null)
const chooseTariff = computed(() => tariffUnassigned.value && tariff.data.value?.required === true)
const quotaCounts = computed(() => {
  const counts = quota.value.counts
  if (!counts) return ''
  const lastTwo = counts.limit % 100
  const noun = counts.limit % 10 === 1 && lastTwo !== 11 ? 'точки' : 'точек'
  return `${tariffName.value} · Занято ${counts.used} из ${counts.limit} ${noun}`
})
const quotaFetching = tariff.isFetching
const quotaIsFull = computed(() => {
  const counts = quota.value.counts
  return counts ? counts.used >= counts.limit : false
})
const limitMessage = 'Для новой точки выберите другой тариф.'
const quotaExplanation =
  'В лимит входят действующие точки и точки с подключением, которое занимает слот. Каждая точка считается один раз.'
const quotaMessage = computed(() => {
  if (quota.value.status === 'unavailable') return 'Не удалось проверить лимит точек.'
  if (conflictPending.value && quota.value.status === 'loading') {
    return 'Проверяем лимит точек после отказа в добавлении…'
  }
  if (quota.value.status === 'loading' && !tariff.data.value) return 'Проверяем лимит точек…'
  if (quota.value.status === 'full') return limitMessage
  if (quota.value.status === 'required') return 'Чтобы добавить точку, сначала выберите тариф.'
  return ''
})

const selectedId = ref<string | null>(null)
const hoursDirty = ref(false)
const hoursBusy = ref(false)
const creationBlocked = computed(
  () => hoursBusy.value || conflictPending.value || !quota.value.canCreate,
)
let tenantGeneration = 0
watch(
  tenantId,
  () => {
    tenantGeneration += 1
    conflictPending.value = false
    companyStatus.value = 'idle'
    scheduleStatus.value = 'idle'
    selectedId.value = null
    hoursDirty.value = false
    hoursBusy.value = false
    dialogOpen.value = false
    editing.value = null
    decideLeave(false)
  },
  { flush: 'sync' },
)
const allLocations = computed(() => locations.data.value ?? [])
watch(
  allLocations,
  (items) => {
    if (!items.some((item) => item.id === selectedId.value)) {
      selectedId.value = items.find((item) => item.active)?.id ?? items[0]?.id ?? null
    }
  },
  { immediate: true },
)
const selected = computed<Location | null>(
  () => allLocations.value.find((item) => item.id === selectedId.value) ?? null,
)
const scheduleStartsNew = ref(false)
watch(
  () => [tenantId.value, selected.value?.id] as const,
  () => {
    scheduleStartsNew.value = !selected.value?.businessHours.length
  },
  { immediate: true },
)
const scheduleIntro = computed(() => {
  if (!selected.value) return ''
  const timezone = timeZoneLabel(selected.value.timezone)
  const scheduleNote = 'Вне графика счётчик ожидания приостанавливается.'
  return scheduleStartsNew.value
    ? `${timezone}. Часы ниже — черновик для первой настройки. ${scheduleNote}`
    : `${timezone}. ${scheduleNote}`
})
type Status = 'saving' | 'saved' | 'error' | 'dirty' | 'idle'
const companyStatus = ref<Status>('idle')
const scheduleStatus = ref<Status>('idle')
function updateScheduleStatus(status: Status) {
  scheduleStatus.value = status
  if (status === 'saved') scheduleStartsNew.value = false
}

/**
 * Несохранённый график защищён окном «Сохранить изменения графика?» (Figma «Настройки»): смена точки и
 * уход со страницы идут дальше только по «Продолжить без сохранения»; закрытие окна и
 * «К редактированию» оставляют всё как есть.
 */
const leaveOpen = ref(false)
let leaveDecision: ((leave: boolean) => void) | null = null
function askToLeave(): Promise<boolean> {
  leaveDecision?.(false)
  leaveOpen.value = true
  return new Promise((resolve) => {
    leaveDecision = resolve
  })
}
function decideLeave(leave: boolean): void {
  const decision = leaveDecision
  leaveDecision = null
  leaveOpen.value = false
  decision?.(leave)
}
watch(leaveOpen, (isOpen) => {
  if (!isOpen && leaveDecision) decideLeave(false)
})

async function selectLocation(id: string | undefined, trigger?: HTMLElement): Promise<void> {
  if (!id || id === selectedId.value || hoursBusy.value) return
  const origin =
    trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  origin?.focus()
  if (hoursDirty.value && !(await askToLeave())) {
    await nextTick()
    if (origin?.isConnected) origin.focus()
    return
  }
  selectedId.value = id
}

async function confirmDeparture(): Promise<boolean> {
  if (hoursBusy.value) return false
  if (!hoursDirty.value) return true
  const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const leave = await askToLeave()
  if (!leave) {
    await nextTick()
    if (origin?.isConnected) origin.focus()
  }
  return leave
}
onBeforeRouteLeave(confirmDeparture)
useWorkspaceSwitchGuard(confirmDeparture)
function beforeUnload(event: BeforeUnloadEvent): void {
  if (!hoursDirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
// Страница уходит вместе с окном и слушателем: ни подвисшего вопроса, ни «Покинуть сайт?» без причины.
onBeforeUnmount(() => {
  tenantGeneration += 1
  window.removeEventListener('beforeunload', beforeUnload)
  decideLeave(false)
})
watch(hoursDirty, (dirty) => {
  if (dirty) window.addEventListener('beforeunload', beforeUnload)
  else window.removeEventListener('beforeunload', beforeUnload)
})

const dialogOpen = ref(false)
const dialogTrigger = ref<HTMLElement | null>(null)
const locationsTitle = ref<HTMLElement | null>(null)
const editing = ref<Location | null>(null)
function returnDialogFocus(): HTMLElement | null {
  const trigger = dialogTrigger.value
  if (trigger?.isConnected && trigger.getClientRects().length && !trigger.matches(':disabled')) {
    return trigger
  }
  const availableAdd = locationsTitle.value
    ?.closest('section')
    ?.querySelector<HTMLElement>('[data-settings-add]:not(:disabled)')
  return availableAdd ?? locationsTitle.value
}
function openCreate(event: Event): void {
  if (creationBlocked.value) return
  dialogTrigger.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  dialogTrigger.value?.focus()
  editing.value = null
  dialogOpen.value = true
}
function openEdit(location: Location, event: Event): void {
  dialogTrigger.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  dialogTrigger.value?.focus()
  editing.value = location
  dialogOpen.value = true
}
async function refreshQuota(): Promise<void> {
  const generation = tenantGeneration
  const result = await tariff.refetch()
  if (generation === tenantGeneration && result.isSuccess) conflictPending.value = false
}
function onLocationFailure(error: unknown): void {
  if (editing.value || !isApiError(error)) return
  if (error.httpStatus !== 409 || error.code !== 'TARIFF_STRUCTURE_LIMIT') return
  conflictPending.value = true
  void refreshQuota()
}

const organizationData = organization.data
const organizationPending = organization.isPending
const organizationError = organization.error
const locationList = locations.data
const locationsPending = locations.isPending
const locationsError = locations.isError
const locationsErrorCause = locations.error
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 pb-2 md:gap-5">
    <SettingsPageHead
      title="Компания и график"
      subtitle="Параметры компании и график точки сохраняются отдельно."
    />

    <section aria-labelledby="company-title" class="company-panel">
      <div class="flex min-h-[26px] flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h3 id="company-title" class="text-xl leading-[26px] font-semibold text-ink">Компания</h3>
        <SettingsSaveStatus
          :class="{ 'sr-only': companyStatus === 'idle' }"
          data-testid="settings-company-status"
          :status="companyStatus"
        />
      </div>
      <div
        v-if="organizationPending"
        role="status"
        aria-label="Загрузка компании"
        class="grid gap-4 md:grid-cols-3"
      >
        <UiSkeleton v-for="field in 3" :key="field" class="h-[74px]" />
      </div>
      <UiErrorState
        v-else-if="!organizationData"
        :error="organizationError"
        title="Не удалось загрузить компанию"
        @retry="organization.refetch()"
      />
      <OrganizationForm
        v-else
        :key="tenantId"
        :tenant-id="tenantId"
        :organization="organizationData"
        @status="companyStatus = $event"
      />
      <UiAlert
        v-if="organizationData && organizationError"
        tone="warning"
        title="Данные компании не обновились"
      >
        <UiButton variant="secondary" @click="organization.refetch()"
          >Повторить загрузку компании</UiButton
        >
      </UiAlert>
    </section>

    <div
      data-testid="settings-points-schedule"
      class="grid min-w-0 items-start gap-4 md:gap-5 lg:grid-cols-[minmax(260px,36.1%)_minmax(0,1fr)] lg:gap-4"
    >
      <section aria-labelledby="locations-title" class="company-panel">
        <div class="flex items-center gap-2">
          <h3
            id="locations-title"
            ref="locationsTitle"
            tabindex="-1"
            class="min-w-0 flex-1 text-xl leading-[26px] font-semibold text-ink lg:flex-none"
          >
            Точки
          </h3>
          <button
            v-if="allLocations.length"
            type="button"
            class="grid size-11 shrink-0 place-items-center rounded-field text-brand hover:bg-brand/10 disabled:opacity-40"
            aria-label="Добавить точку"
            :disabled="creationBlocked"
            data-settings-add
            @click="openCreate"
          >
            <UiGlyph name="plus" class="size-5" />
          </button>
          <button
            v-if="selected"
            type="button"
            class="grid size-11 shrink-0 place-items-center rounded-field text-brand hover:bg-brand/10 disabled:opacity-40 lg:ml-auto"
            aria-label="Изменить точку"
            :disabled="hoursBusy"
            @click="openEdit(selected, $event)"
          >
            <UiGlyph name="pencil" class="size-[18px]" />
          </button>
        </div>

        <section
          aria-label="Лимит точек"
          class="flex flex-col gap-1 rounded-xl bg-[#f0f5fb] px-3.5 pt-3 pb-1.5 text-[15px] leading-[22px] text-[#495b72]"
        >
          <p v-if="quotaCounts" class="text-base font-semibold text-ink">{{ quotaCounts }}</p>
          <p v-else-if="tariffName" class="text-base font-semibold text-ink">{{ tariffName }}</p>
          <p v-if="tariffUnassigned">Тариф не назначен.</p>
          <p v-if="quota.status === 'unavailable'" role="status">
            {{ quotaMessage }}
            <template v-if="quotaCounts">Показаны последние загруженные значения.</template>
          </p>
          <p v-else-if="quota.status === 'loading' && quotaMessage && !quotaCounts" role="status">
            {{ quotaMessage }}
          </p>
          <p v-else-if="quota.status === 'required'">{{ quotaMessage }}</p>
          <p v-if="quotaCounts">
            {{ quotaIsFull ? `${limitMessage} ${quotaExplanation}` : quotaExplanation }}
          </p>
          <UiButton
            v-if="quota.status === 'unavailable'"
            variant="secondary"
            class="mt-1 self-start"
            :disabled="quotaFetching"
            @click="refreshQuota()"
            >Повторить проверку квоты</UiButton
          >
          <RouterLink
            v-if="tariffName || chooseTariff"
            :to="{ name: 'settings-tariff', query: { from: 'locations' } }"
            class="inline-flex min-h-11 w-fit items-center rounded-field font-semibold text-link hover:underline focus-visible:outline-2 focus-visible:outline-link"
            >{{ chooseTariff ? 'Выбрать тариф' : 'Сравнить тарифы' }}</RouterLink
          >
        </section>

        <div
          v-if="locationsPending"
          role="status"
          aria-label="Загрузка точек"
          class="flex flex-col gap-4"
        >
          <UiSkeleton v-for="card in 3" :key="card" class="h-[44px]" />
        </div>
        <UiErrorState
          v-else-if="!locationList"
          :error="locationsErrorCause"
          title="Не удалось загрузить точки"
          @retry="locations.refetch()"
        />
        <div v-else-if="!allLocations.length" class="flex flex-col gap-3">
          <h4 class="text-base font-medium">Точек пока нет</h4>
          <p class="text-sm leading-5 text-secondary">
            Добавьте точку, чтобы задать её часовой пояс и пороги ожидания.
          </p>
          <UiButton
            variant="secondary"
            :disabled="creationBlocked"
            data-settings-add
            @click="openCreate"
            >Добавить точку</UiButton
          >
        </div>
        <template v-else>
          <ul aria-label="Список точек" class="flex min-w-0 flex-wrap gap-2">
            <li v-for="location in allLocations" :key="location.id" class="min-w-0 max-w-full">
              <SettingsPointCard
                :location="location"
                :selected="selectedId === location.id"
                :disabled="hoursBusy"
                @select="selectLocation(location.id, $event)"
              />
            </li>
          </ul>
          <template v-if="selected">
            <dl class="border-b border-line pb-4 text-[15px] leading-[22px] text-[#495b72]">
              <div class="point-detail">
                <dt>Состояние точки</dt>
                <dd>{{ selected.active ? 'Активна' : 'Неактивна' }}</dd>
              </div>
            </dl>
            <h4 class="text-base leading-[22px] font-semibold text-ink">Пороги ожидания</h4>
            <dl class="flex flex-col gap-3 text-[15px] leading-[22px] text-[#495b72]">
              <div class="point-detail">
                <dt>Нет ответа</dt>
                <dd>{{ selected.responseThresholdMinutes }} мин</dd>
              </div>
              <div class="point-detail">
                <dt>Следующий шаг</dt>
                <dd>{{ selected.agreementThresholdMinutes }} мин</dd>
              </div>
            </dl>
          </template>
          <p class="text-[15px] leading-[22px] text-[#495b72]">
            Порог считается в рабочие минуты выбранной точки.
          </p>
        </template>
        <UiAlert
          v-if="locationList && locationsError"
          tone="warning"
          title="Список точек не обновился"
        >
          <UiButton variant="secondary" @click="locations.refetch()"
            >Повторить загрузку точек</UiButton
          >
        </UiAlert>
      </section>

      <section aria-labelledby="schedule-title" class="company-panel">
        <div class="flex min-h-[26px] flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <h3
            id="schedule-title"
            class="min-w-0 max-w-full text-xl leading-[26px] font-semibold break-words text-ink"
          >
            {{
              selected
                ? `График точки «${selected.name}»`
                : locationList
                  ? 'График появится после добавления точки'
                  : locationsError
                    ? 'График недоступен'
                    : 'График работы'
            }}
          </h3>
          <SettingsSaveStatus
            v-if="selected"
            :class="{ 'sr-only': scheduleStatus === 'idle' }"
            data-testid="settings-schedule-status"
            :status="scheduleStatus"
            schedule
          />
        </div>
        <BusinessHoursEditor
          v-if="selected"
          :key="`${tenantId}:${selected.id}`"
          :tenant-id="tenantId"
          :location="selected"
          appearance="settings"
          :intro="scheduleIntro"
          @update:dirty="hoursDirty = $event"
          @busy="hoursBusy = $event"
          @status="updateScheduleStatus"
        />
        <p v-else-if="locationList" class="text-sm leading-5 text-secondary">
          Для каждой точки задаётся своя неделя и местное время.
        </p>
        <p v-else-if="locationsError" class="text-sm text-secondary">
          Сначала повторите загрузку точек. Сохранённые графики не изменены.
        </p>
        <div v-else role="status" aria-label="Загрузка графика" class="flex flex-col gap-4">
          <UiSkeleton v-for="day in WEEKDAYS" :key="day.weekday" class="h-[54px]" />
        </div>
      </section>
    </div>

    <UiSheetDialog
      v-model:open="leaveOpen"
      vnext
      title="Сохранить изменения графика?"
      description="У вас есть несохранённые изменения недельного расписания."
      description-in-body
      settings-form
      size="sm"
      footer-fill
    >
      <p class="text-base leading-6 font-semibold text-ink lg:text-sm lg:leading-5 lg:font-normal">
        Вернитесь к редактированию и сохраните всю неделю или продолжите без сохранения. Ранее
        сохранённый график останется без изменений.
      </p>
      <template #footer>
        <UiButton variant="secondary" @click="decideLeave(false)">К редактированию</UiButton>
        <UiButton variant="secondary" @click="decideLeave(true)"
          >Продолжить без сохранения</UiButton
        >
      </template>
    </UiSheetDialog>
    <LocationFormDialog
      :key="tenantId"
      v-model:open="dialogOpen"
      :return-focus="returnDialogFocus"
      :tenant-id="tenantId"
      :location="editing"
      :default-timezone="organizationData?.defaultTimezone ?? 'Europe/Moscow'"
      :creation-blocked="creationBlocked"
      :creation-block-message="quotaMessage"
      @failed="onLocationFailure"
    >
      <template #creation-block-action>
        <UiButton
          v-if="quota.status === 'unavailable'"
          variant="secondary"
          class="mt-2"
          :disabled="quotaFetching"
          @click="refreshQuota()"
          >Повторить проверку квоты</UiButton
        >
      </template>
    </LocationFormDialog>
  </div>
</template>

<style scoped>
.company-panel {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 14px;
  border-radius: 24px;
  padding: 16px;
  background: var(--color-paper);
  box-shadow: 0 4px 16px rgb(60 88 125 / 5%);
}

.point-detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
}

.point-detail dd {
  color: var(--color-ink);
  font-weight: 600;
}

@media (min-width: 768px) {
  .company-panel {
    gap: 16px;
    padding: 22px;
  }
}

@media (min-width: 1024px) {
  .company-panel {
    padding: 24px;
    box-shadow: 0 4px 8px rgb(60 88 125 / 5%);
  }

  .point-detail {
    grid-template-columns: minmax(0, 1.22fr) minmax(0, 1fr);
    gap: 12px;
  }
}
</style>
