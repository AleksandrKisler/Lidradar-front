<script setup lang="ts">
/**
 * Регистрация US-M01-01 на одном маршруте `/register` (Figma 691:3945 и сетки 461:5460/5475/5490):
 * A — открытая регистрация, B2 — код приглашения, B3 — данные после проверенного кода,
 * C — общая регистрация закрыта (warning внутри карточки). Переходы, проверка кода, контекст
 * приглашения и результат отправки — в `useRegistrationFlow`; форма данных общая для A/B3/C.
 *
 * `loading` — каркас до первичной загрузки сессии (`App.vue`). В этом режиме модель не создаётся:
 * нет запросов режима или кода, контекст вкладки не читается и не пишется, адрес не меняется.
 * Вид каркаса выбирается только по текущему адресу.
 */
import { computed, onMounted, ref } from 'vue'
import { UiAlert, UiCard, UiErrorState } from '@/shared/ui'
import {
  AuthLegalLinks,
  InvitationCodeForm,
  RegisterForm,
  useRegistrationFlow,
  type RegistrationView,
} from '@/features/auth-session'

const props = defineProps<{
  /** Первичная загрузка сессии: каркас без динамики и без побочных действий. */
  loading?: boolean
}>()

const flow = props.loading ? null : useRegistrationFlow()

/** Каркас до загрузки сессии: B2 для приглашения или ссылки с кодом, иначе общий каркас A/C. */
function initialSkeleton(): RegistrationView {
  const query = new URLSearchParams(window.location.search)
  return query.get('flow') === 'invite' || query.has('code') ? 'invite-code' : 'mode-loading'
}
const skeletonView = props.loading ? initialSkeleton() : null

const view = computed<RegistrationView>(() => flow?.view.value ?? skeletonView ?? 'mode-loading')
/** Каркас начальной загрузки или ожидание ответа: подписи на месте, данных нет. */
const skeleton = computed(
  () => props.loading || view.value === 'mode-loading' || view.value === 'invite-restoring',
)
const isCodeStep = computed(() => view.value === 'invite-code')
const busy = computed(() => flow?.submitBusy.value ?? false)

const unknownOutcome = computed(() => flow?.submitStatus.value === 'outcome-unknown')

/** Ссылка к шагу приглашения: в A/C и при сбое режима — переход на B2, в B3 — сброс проверки. */
const switchLink = computed(() => {
  switch (view.value) {
    case 'open':
    case 'closed':
    case 'mode-error':
    case 'mode-loading':
      return 'Использовать код приглашения'
    case 'invite-details':
    case 'invite-restoring':
      return 'Использовать другое приглашение'
    default:
      return null
  }
})
const switchActive = computed(() => !skeleton.value && !busy.value && !flow?.submitLocked.value)

const formVariant = computed(() =>
  view.value === 'closed' ? 'closed' : view.value === 'open' ? 'open' : 'invite',
)

/** B2, появившийся переходом внутри страницы (а не при открытии), получает фокус в поле кода. */
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})

/** Успешная проверка объявляется вспомогательным технологиям; фокус уходит в форму данных. */
const announcement = computed(() =>
  view.value === 'invite-details' && flow?.openedByCheck.value ? 'Приглашение проверено.' : '',
)
</script>

<template>
  <div
    class="registration-vnext flex flex-col gap-6"
    :class="isCodeStep ? 'registration-code-step' : ''"
  >
    <UiCard :padded="false" class="auth-card flex flex-col gap-6 p-6 md:p-8">
      <UiAlert v-if="view === 'closed'" tone="warning" icon="error" title="Регистрация закрыта">
        Доступ только по приглашению.
      </UiAlert>
      <UiAlert
        v-if="view === 'invite-details' && !unknownOutcome"
        tone="success"
        title="Приглашение проверено"
      >
        Заполните данные для создания аккаунта.
      </UiAlert>
      <div v-if="isCodeStep" class="flex flex-col gap-2">
        <h1 class="text-metric font-semibold text-ink">Регистрация по приглашению</h1>
        <p class="text-base text-secondary">
          Вставьте код приглашения. Мы проверим его автоматически, и вы сможете создать аккаунт.
        </p>
      </div>
      <div v-else-if="view === 'mode-error' && flow" class="flex flex-col gap-2">
        <h1 class="text-metric font-semibold text-ink">Создать аккаунт</h1>
        <RouterLink
          v-if="switchActive"
          :to="flow.inviteLocation.value"
          class="flex h-[46px] items-center text-note font-semibold text-link hover:underline"
        >
          {{ switchLink }}
        </RouterLink>
      </div>

      <InvitationCodeForm
        v-if="isCodeStep"
        :loading="props.loading"
        :value="flow?.code.value ?? ''"
        :status="flow?.codeStatus.value ?? 'idle'"
        :retry-seconds="flow?.codeRetrySeconds.value ?? 0"
        :autofocus="mounted"
        @code-input="(value, composing) => flow?.inputCode(value, composing)"
        @check="flow?.submitCode()"
      />
      <UiErrorState
        v-else-if="view === 'mode-error' && flow"
        :error="flow.modeError.value"
        title="Не удалось загрузить форму регистрации"
        @retry="flow.retryMode()"
      />
      <RegisterForm
        v-else
        :key="skeleton ? 'skeleton' : view"
        :loading="skeleton"
        :variant="formVariant"
        :draft="flow?.draft"
        :status="flow?.submitStatus.value ?? 'idle'"
        :error="flow?.submitError.value ?? null"
        :retry-seconds="flow?.registerRetrySeconds.value ?? 0"
        :autofocus="flow?.openedByCheck.value ?? false"
        @update:draft="(next) => flow && Object.assign(flow.draft, next)"
        @edit="flow?.onDraftEdited()"
        @submit="(values) => flow?.submit(values)"
        @retry-session="flow?.retrySession()"
      >
        <template #header>
          <div class="flex flex-col gap-2">
            <h1 class="text-metric font-semibold text-ink">Создать аккаунт</h1>
            <p v-if="skeleton" class="text-base text-secondary">Загружаем форму регистрации…</p>
            <p v-else-if="view === 'open'" class="text-base text-secondary">
              Заполните имя, электронную почту и пароль, чтобы создать аккаунт.
            </p>
            <div v-if="switchLink" class="flex h-[46px] items-center">
              <template v-if="!switchActive">
                <span class="text-note font-semibold text-link opacity-45">{{ switchLink }}</span>
              </template>
              <button
                v-else-if="view === 'invite-details'"
                type="button"
                class="text-left text-note font-semibold text-link hover:underline"
                @click="flow?.useOtherInvitation()"
              >
                {{ switchLink }}
              </button>
              <RouterLink
                v-else-if="flow"
                :to="flow.inviteLocation.value"
                class="text-note font-semibold text-link hover:underline"
                >{{ switchLink }}</RouterLink
              >
            </div>
          </div>
        </template>
      </RegisterForm>

      <p
        v-if="!unknownOutcome"
        class="register-signin flex min-h-[46px] items-center justify-center text-center text-note text-secondary"
      >
        <span
          >Уже есть аккаунт?
          <RouterLink
            :to="{ name: 'login' }"
            class="inline-flex min-h-[46px] items-center font-semibold text-link hover:underline"
            >Войти</RouterLink
          ></span
        >
      </p>
      <AuthLegalLinks v-if="isCodeStep || view === 'mode-error'" />
    </UiCard>
    <p class="sr-only" role="status">{{ announcement }}</p>
  </div>
</template>

<style scoped>
.registration-vnext :deep(form > .ui-field:nth-child(-n + 2)) {
  margin-bottom: 4px;
}
.register-signin {
  min-height: 63px;
  border-top: 1px solid var(--color-line);
  padding-top: 16px;
}
@media (max-width: 767px) {
  .registration-vnext :deep(.auth-card) {
    gap: 24px;
  }
  .register-signin {
    min-height: 46px;
    border-top: 0;
    padding-top: 0;
  }
}
</style>
