<script setup lang="ts">
/**
 * Смена пароля вошедшим пользователем (ADR 0058).
 *
 * Нужен текущий пароль: он подтверждает владельца сессии. Неверный текущий пароль сервер отвечает
 * `403 INVALID_CURRENT_PASSWORD`, а не `401`, поэтому опечатка не разлогинивает: ошибка показывается
 * у поля. Попытки ограничены (5 за 15 минут): после предела форма показывает обратный отсчёт. После
 * успеха сервер завершает остальные сессии, текущая остаётся, а пароли удаляются из состояния формы.
 */
import { computed, ref } from 'vue'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/valibot'
import { describeError, isApiError } from '@/shared/api'
import { formatWait, useRetryAfter } from '@/shared/lib'
import { UiAlert, UiButton, UiField, UiPasswordInput } from '@/shared/ui'
import { changePassword } from '@/entities/session'
import { PASSWORD_MIN_LENGTH, changePasswordSchema } from '../model/schemas'

defineProps<{ account?: boolean }>()

const emit = defineEmits<{ changed: [] }>()

const retry = useRetryAfter('lidradar.password-change.retryUntil')
const { defineField, handleSubmit, errors, resetForm, setFieldError, isSubmitting } = useForm({
  validationSchema: toTypedSchema(changePasswordSchema),
  initialValues: { currentPassword: '', password: '', confirmation: '' },
})
const [currentPassword] = defineField('currentPassword')
const [password] = defineField('password')
const [confirmation] = defineField('confirmation')

const submitError = ref<unknown>(null)
const changed = ref(false)

const errorView = computed(() => {
  const error = submitError.value
  if (error === null) return null
  if (isApiError(error) && error.isRateLimited) {
    return {
      tone: 'warning' as const,
      title: 'Слишком много попыток',
      text: `Проверьте текущий пароль и повторите через ${formatWait(retry.secondsLeft.value)}.`,
    }
  }
  const described = describeError(error)
  return { tone: 'danger' as const, title: described.title, text: described.description }
})

const onSubmit = handleSubmit(async (values) => {
  if (retry.active.value) return
  submitError.value = null
  changed.value = false
  try {
    await changePassword({ currentPassword: values.currentPassword, newPassword: values.password })
    resetForm({ values: { currentPassword: '', password: '', confirmation: '' } })
    changed.value = true
    emit('changed')
  } catch (error) {
    if (isApiError(error) && error.code === 'INVALID_CURRENT_PASSWORD') {
      setFieldError('currentPassword', 'Текущий пароль не подошёл')
      return
    }
    submitError.value = error
    if (isApiError(error) && error.isRateLimited) retry.start(error.retryAfterSeconds ?? 60)
  }
})
</script>

<template>
  <form
    :class="account ? 'account-row' : 'flex max-w-md flex-col gap-5'"
    novalidate
    @submit.prevent="onSubmit"
  >
    <h2 v-if="account" class="account-heading">Смена пароля</h2>
    <div :class="account ? 'account-body grid gap-3' : 'contents'">
      <p v-if="account && !changed && !errorView" class="text-account-muted">
        На этом устройстве вы останетесь в аккаунте. На остальных потребуется войти снова.
      </p>
      <UiField
        v-slot="{ id, describedBy, invalid }"
        label="Текущий пароль"
        :error="errors.currentPassword"
      >
        <UiPasswordInput
          :id="id"
          v-model="currentPassword"
          name="current-password"
          :placeholder="account ? 'Введите текущий пароль' : undefined"
          autocomplete="current-password"
          :described-by="describedBy"
          :invalid="invalid"
        />
      </UiField>
      <UiField
        v-slot="{ id, describedBy, invalid }"
        label="Новый пароль"
        :description="account ? undefined : `Не меньше ${PASSWORD_MIN_LENGTH} символов`"
        :error="errors.password"
      >
        <UiPasswordInput
          :id="id"
          v-model="password"
          name="new-password"
          :placeholder="account ? `Не меньше ${PASSWORD_MIN_LENGTH} символов` : undefined"
          autocomplete="new-password"
          :described-by="describedBy"
          :invalid="invalid"
        />
      </UiField>
      <UiField
        v-slot="{ id, describedBy, invalid }"
        label="Повторите новый пароль"
        :error="errors.confirmation"
      >
        <UiPasswordInput
          :id="id"
          v-model="confirmation"
          name="confirm-password"
          :placeholder="account ? 'Введите новый пароль ещё раз' : undefined"
          autocomplete="new-password"
          :described-by="describedBy"
          :invalid="invalid"
        />
      </UiField>

      <UiAlert
        v-if="errorView"
        :class="account ? 'order-first' : undefined"
        :privacy-page="account"
        :tone="errorView.tone"
        :title="errorView.title"
      >
        {{ errorView.text }}
      </UiAlert>
      <UiAlert
        v-if="changed"
        :class="account ? 'order-first' : undefined"
        :privacy-page="account"
        tone="success"
        title="Пароль изменён"
      >
        {{
          account
            ? 'Вы остались в этом браузере. На остальных устройствах потребуется войти снова.'
            : 'На остальных устройствах вы вышли из аккаунта. Мы отправили уведомление на вашу почту.'
        }}
      </UiAlert>
    </div>

    <div :class="account ? 'account-action' : undefined">
      <UiButton
        :class="account ? 'account-button' : undefined"
        type="submit"
        :loading="isSubmitting"
        :disabled="retry.active.value"
      >
        {{
          retry.active.value
            ? `Повторить через ${formatWait(retry.secondsLeft.value)}`
            : isSubmitting && account
              ? 'Меняем пароль…'
              : 'Сменить пароль'
        }}
        <slot v-if="!isSubmitting && !retry.active.value" name="action-icon" />
      </UiButton>
    </div>
  </form>
</template>
