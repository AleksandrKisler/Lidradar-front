<script setup lang="ts">
/**
 * Выбор рабочего пространства по макету «Рабочие пространства» (Figma 477:8415 и состояния).
 * Показывается автоматически, если запомненный выбор недействителен, и по прямому
 * переходу для смены организации.
 */
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from 'vue-router'
import { sanitizeReturnPath } from '@/shared/lib'
import { UiAlert, UiButton, UiIcon, UiPageIntro } from '@/shared/ui'
import { useSessionStore } from '@/entities/session'
import { WorkspaceList } from '@/features/select-workspace'

defineProps<{
  /** Первичная загрузка: каркас списка без данных (Figma «Первичная загрузка»). */
  loading?: boolean
  loadFailed?: boolean
}>()
const emit = defineEmits<{ retryLoad: [] }>()

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

async function openTarget(): Promise<void> {
  const failure = await router.replace(
    sanitizeReturnPath(route.query.redirect) ?? { name: 'radar' },
  )
  // Переход, который не состоялся, — неудача открытия; «уже там» (duplicated) неудачей не считается.
  if (
    isNavigationFailure(failure) &&
    !isNavigationFailure(failure, NavigationFailureType.duplicated)
  ) {
    throw new Error('navigation failed')
  }
}
</script>

<template>
  <div>
    <UiPageIntro
      class="access-intro"
      narrow
      title="Выберите рабочее пространство"
      description="Данные организаций разделены. Выберите пространство, с которым хотите работать сейчас."
      description-mobile="У каждой организации свои данные."
    />
    <div v-if="loadFailed" class="flex flex-col gap-4">
      <UiAlert tone="danger" title="Не удалось загрузить пространства">
        Проверьте подключение и обновите список.
      </UiAlert>
      <UiButton
        class="w-full min-h-10 h-10! md:h-input! md:w-auto md:self-start"
        @click="emit('retryLoad')"
      >
        Повторить
      </UiButton>
    </div>
    <WorkspaceList v-else :loading="loading" :open="openTarget" />
    <div
      class="mt-6 flex flex-col items-center gap-2 text-center text-[15px] leading-[22px] text-secondary md:mt-7"
    >
      <p v-if="session.canCreateOrganization && !loading && !loadFailed">
        Нужно новое пространство?
        <RouterLink
          :to="{ name: 'onboarding-company', query: { new: '1' } }"
          class="text-link hover:underline"
        >
          Создать организацию
        </RouterLink>
      </p>
      <p class="flex items-center gap-2">
        <span class="hidden md:inline">Получили код от владельца?</span>
        <RouterLink
          :to="{ name: 'invitations-accept' }"
          class="inline-flex min-h-11 items-center gap-2 font-semibold text-link hover:underline md:min-h-[46px]"
        >
          <span class="md:hidden">Ввести код приглашения</span>
          <span class="hidden md:inline">Принять приглашение</span>
          <UiIcon name="arrow-forward" class="hidden size-5 text-brand md:block" />
        </RouterLink>
      </p>
    </div>
  </div>
</template>
