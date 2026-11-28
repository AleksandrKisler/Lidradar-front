<script setup lang="ts">
/**
 * Заголовок карточки гостевых страниц Access (Figma «Восстановление пароля», «Новый пароль»,
 * «Ссылка восстановления», «Подтверждение почты»): надпись над заголовком, заголовок и пояснение.
 * `danger` окрашивает надпись в красный — признак отклонённой ссылки.
 */
defineProps<{
  eyebrow?: string
  title: string
  description?: string | undefined
  danger?: boolean | undefined
}>()
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <p
      v-if="eyebrow"
      data-testid="auth-eyebrow"
      :class="['text-[15px] leading-[22px] font-semibold', danger ? 'text-danger' : 'text-ink']"
    >
      {{ eyebrow }}
    </p>
    <h1 tabindex="-1" class="text-[28px] leading-[34px] font-semibold text-ink focus:outline-none">
      {{ title }}
    </h1>
    <p
      v-if="description"
      class="text-base leading-[22px] break-words text-ink"
      data-testid="auth-card-description"
    >
      {{ description }}
    </p>
    <slot />
  </div>
</template>
