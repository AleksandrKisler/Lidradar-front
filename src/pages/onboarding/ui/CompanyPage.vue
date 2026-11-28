<script setup lang="ts">
/**
 * Шаг 1 по существующему макету «Компания»: при возврате редактируется выбранная компания.
 * Отдельный запрос нового пространства задаётся ссылкой из списка пространств.
 */
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  UiAccessDenied,
  UiAlert,
  UiButton,
  UiErrorState,
  UiGlyph,
  UiIcon,
  UiPageIntro,
} from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { fetchOrganization, organizationKeys, type Organization } from '@/entities/organization'
import { CreateOrganizationForm } from '@/features/create-organization'
import { useOnboardingState } from '../model/state'

const props = defineProps<{
  /** Первичная загрузка: каркас формы без динамики (Figma «Первичная загрузка»). */
  loading?: boolean
}>()

const router = useRouter()
const route = useRoute()
const session = useSessionStore()
const state = useOnboardingState()
const requested = typeof route.query.company === 'string' ? route.query.company : null
const confirmed = ref(requested !== null)
/**
 * Право создать организацию читается один раз при открытии страницы (ADR 0057). Создание тратит право,
 * и после перечитывания сессии `canCreateOrganization` становится ложным: форма, привязанная к живому
 * значению, размонтировалась бы раньше, чем сообщит об успехе, и переход к следующему шагу потерялся бы.
 */
const mayCreate = session.canCreateOrganization
const editingTenant = ref(route.query.new === '1' ? null : (requested ?? session.tenantId))
let active = true
onBeforeUnmount(() => {
  active = false
})
const owner = session.user?.id
const organization = useQuery({
  queryKey: computed(() => organizationKeys.detail(editingTenant.value ?? '')),
  enabled: computed(
    () =>
      !props.loading &&
      editingTenant.value !== null &&
      (requested !== null || session.can('organization.manage')),
  ),
  retry: false,
  staleTime: requested ? 0 : 300_000,
  queryFn: async ({ signal }) => {
    if (requested) {
      await session.refresh()
      if (
        !active ||
        session.user?.id !== owner ||
        !session.selectTenant(requested) ||
        !session.can('organization.manage')
      )
        throw new Error('Компания недоступна')
    }
    return fetchOrganization(editingTenant.value!, signal)
  },
})
const editing = computed(() => editingTenant.value !== null)
// Фоновый refetch уже проверенной компании не должен удалять форму и кнопку
// между началом и завершением клика. Первичная проверка company query остаётся.
const requestedCompanyReady = computed(
  () =>
    requested !== null &&
    organization.data.value?.id === requested &&
    session.tenantId === requested &&
    session.can('organization.manage'),
)
const formLoading = computed(
  () =>
    props.loading ||
    (editing.value && organization.isPending.value) ||
    (requested !== null && organization.isFetching.value && !requestedCompanyReady.value),
)
const actionLabel = computed(() =>
  editing.value || confirmed.value ? 'Сохранить и продолжить' : 'Создать компанию и выбрать тариф',
)

watch(
  () => session.tenantId,
  (tenantId) => {
    // Во время первого POST /auth/me выбирает созданную компанию до события created.
    if (editing.value && !requested) editingTenant.value = tenantId
  },
)
watchEffect(() => {
  if (
    !props.loading &&
    !confirmed.value &&
    route.name === 'onboarding-company' &&
    route.query.new !== '1' &&
    session.memberships.length &&
    !session.tenantId
  ) {
    void router.replace({ name: 'workspaces', query: { redirect: '/onboarding/company' } })
  }
})

async function onCreated(created: Organization): Promise<void> {
  editingTenant.value = created.id
  if (!active) return
  // Сохраняем шаг 1 в истории уже как редактор созданной компании, без намерения new.
  await router.replace({ name: 'onboarding-company' })
  if (!active) return
  await router.push({ name: 'onboarding-plan' })
}
function onSaved(): void {
  if (active) void router.push({ name: 'onboarding-plan' })
}
function acknowledge(created: Organization) {
  confirmed.value = true
  return router.replace({ name: 'onboarding-company', query: { company: created.id } })
}
</script>

<template>
  <div class="onboarding-company">
    <UiPageIntro
      class="onboarding-intro"
      compact
      :measure="840"
      title="Расскажите о компании"
      description="Аккаунт создан. Укажите название студии, часовой пояс и валюту расчётов."
      description-mobile="Аккаунт создан. Укажите данные студии."
    />
    <UiErrorState
      v-if="editing && organization.isError.value && (requested || !organization.data.value)"
      :error="organization.error.value"
      title="Не удалось загрузить компанию"
      @retry="organization.refetch()"
    />
    <UiAccessDenied
      v-else-if="
        !loading &&
        (!requested || !organization.isFetching.value) &&
        editing &&
        !session.can('organization.manage')
      "
    />
    <CreateOrganizationForm
      v-else-if="editing || mayCreate || loading"
      :key="editingTenant ?? 'new'"
      class="company-form"
      clear-name
      name-placeholder="Введите название компании"
      :loading="formLoading"
      :organization="editing ? organization.data.value : undefined"
      :draft="state?.company.value"
      :field-help="{
        defaultTimezone: 'Время в отчётах и событиях.',
        defaultCurrency: 'Для расчёта потенциала сделок и выручки.',
      }"
      :acknowledge="acknowledge"
      @draft="state && (state.company.value = $event)"
      @created="onCreated"
      @saved="onSaved"
    >
      <template #after-fields>
        <div
          class="company-notice flex gap-3 rounded-field bg-action-pale p-4 text-base leading-[22px] text-ink md:px-8"
        >
          <UiGlyph name="nav-dialogs" class="size-5 shrink-0" />
          <div class="min-w-0">
            <p class="mb-1 font-semibold">Вы управляете действиями</p>
            <p>LidRadar помогает заметить риск. Когда и как ответить клиенту, решаете вы.</p>
          </div>
        </div>
      </template>
      <template #default="{ submitting }">
        <div class="company-form-tail flex flex-col">
          <div
            class="onboarding-actions flex flex-col-reverse gap-2 md:flex-row md:items-center md:justify-between"
          >
            <p class="hidden text-sm leading-5 text-secondary md:block">Далее: Тариф</p>
            <div
              v-if="formLoading"
              class="flex h-input items-center justify-center rounded-button bg-line text-field leading-5 font-medium text-muted md:w-[342px]"
            >
              {{ actionLabel }}
            </div>
            <UiButton
              v-else
              type="submit"
              class="w-full px-4! md:w-auto md:px-5!"
              :class="submitting ? '' : 'md:min-w-[342px]'"
              :loading="submitting"
            >
              <template v-if="submitting">
                <span aria-hidden="true">{{
                  editing || confirmed ? 'Сохраняем…' : 'Создаём компанию…'
                }}</span
                ><span class="sr-only">{{ actionLabel }}</span>
              </template>
              <template v-else
                >{{ actionLabel }}<UiIcon name="arrow-forward" class="size-5"
              /></template>
            </UiButton>
          </div>
        </div>
      </template>
    </CreateOrganizationForm>
    <UiAlert v-else tone="info" title="Организацию создают по приглашению платформы">
      У вашей учётной записи нет права создать организацию. Если вас пригласили в компанию, примите
      приглашение сотрудника; новую организацию можно создать с кодом приглашения платформы.
    </UiAlert>
    <div
      v-if="!loading"
      class="sr-only mt-[26px] flex flex-col items-center gap-2 border-t border-hairline pt-6 text-sm leading-5 text-secondary lg:-mx-10"
    >
      <p v-if="session.memberships.length">
        <RouterLink :to="{ name: 'workspaces' }" class="text-link hover:underline">
          Вернуться к рабочим пространствам
        </RouterLink>
      </p>
      <p class="flex items-center gap-2">
        Вас пригласили в существующую компанию?
        <RouterLink
          :to="{ name: 'invitations-accept' }"
          class="inline-flex items-center gap-2 text-link hover:underline"
        >
          Принять приглашение<UiIcon name="expand-more" class="size-4 -rotate-90" />
        </RouterLink>
      </p>
    </div>
  </div>
</template>

<style scoped>
.onboarding-intro {
  gap: 8px;
  margin-bottom: 32px;
}
.onboarding-intro :deep(> p) {
  font-size: 17px;
  line-height: 24px;
}
@media (max-width: 767px) {
  .onboarding-intro {
    gap: 6px;
    margin-bottom: 20px;
    align-items: stretch;
  }
  .onboarding-company .onboarding-intro :deep(> p) {
    line-height: 24px;
  }
}

.company-form :deep(.organization-fields) {
  padding-inline: 32px;
}
.company-form :deep(.ui-field > p[id$='-description']) {
  display: none;
}
.company-form :deep(.ui-field > p[id$='-error']) {
  color: #9d293b;
  font-weight: 600;
}
.company-form :deep(:is(input.ui-input, select.ui-select-chevron):disabled) {
  background-color: var(--color-panel);
  opacity: 1;
}

.company-form :deep(:is(input.ui-input, select.ui-select-chevron)) {
  font-size: 15px;
}
.company-form :deep(input.ui-input::placeholder) {
  color: var(--color-ink);
}

@media (min-width: 768px) {
  .company-form {
    flex: 1;
  }
  .company-form-tail {
    flex: 1;
  }
  .onboarding-company .company-form-tail .onboarding-actions {
    margin-top: auto;
  }
  .company-form :deep(.ui-field) {
    grid-template-columns: 240px minmax(0, 1fr);
    column-gap: 0;
    padding-block: 32px;
  }
  .company-form :deep(.organization-fields-group) {
    gap: 0;
    border: 1px solid var(--color-line);
    border-radius: var(--radius-card);
    background-color: var(--color-paper);
    padding: 0 32px 24px;
  }
  .company-form :deep(.organization-fields) {
    border: 0;
    padding-inline: 0;
  }
}
@media (max-width: 767px) {
  .company-form :deep(.organization-fields-group) {
    gap: 12px;
    border: 1px solid var(--color-line);
    border-radius: var(--radius-field);
    background-color: var(--color-paper);
    padding: 8px 16px 16px;
  }
  .company-form :deep(.organization-fields) {
    gap: 12px;
    border: 0;
    padding: 0;
  }
  .company-form :deep(.ui-field) {
    gap: 0;
    border: 0;
    padding: 0;
  }
  .company-form :deep(.ui-field label) {
    display: flex;
    min-height: 44px;
    flex: none;
    align-items: center;
  }
  .company-form :deep(.ui-field button[aria-label^='О поле']) {
    margin-left: -6px;
  }
  .company-form :deep(.ui-field button[aria-label^='О поле'] img) {
    width: 24px;
    height: 24px;
  }
  .company-form :deep(.ui-field > p[id$='-error']:not(:empty)) {
    margin-top: 6px;
  }
  .company-form :deep(.ui-field > p[id$='-error']:empty) {
    margin-top: 0;
  }
}
@media (max-width: 359px) {
  .company-form-tail .onboarding-actions button {
    font-size: 14px;
    line-height: 20px;
    padding-inline: 8px !important;
    white-space: normal;
  }
}
</style>
