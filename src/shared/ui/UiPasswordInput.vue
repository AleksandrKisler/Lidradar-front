<script setup lang="ts">
/**
 * Поле пароля с кнопкой показа. Кнопка объявляет своё состояние через
 * `aria-pressed`; значение поля никуда не сохраняется и живёт только в
 * состоянии формы до завершения запроса.
 */
import { ref } from 'vue'
import UiIcon from './UiIcon.vue'
import lockIcon from './assets/vnext/lock.svg?no-inline'

defineOptions({ inheritAttrs: false })

withDefaults(
  defineProps<{
    /** Static lock indicator used by the approved guest forms. */
    indicatorOnly?: boolean | undefined
    /** Optional icon for the concealed password state. */
    concealedIcon?: string | undefined
    id?: string | undefined
    invalid?: boolean | undefined
    describedBy?: string | undefined
    disabled?: boolean | undefined
    autocomplete?: 'current-password' | 'new-password' | undefined
  }>(),
  {
    indicatorOnly: false,
    concealedIcon: undefined,
    id: undefined,
    invalid: false,
    describedBy: undefined,
    disabled: false,
    autocomplete: 'current-password',
  },
)

const model = defineModel<string | undefined>({ default: '' })
const revealed = ref(false)
</script>

<template>
  <div class="relative">
    <input
      :id="id"
      v-model="model"
      v-bind="$attrs"
      :type="revealed ? 'text' : 'password'"
      :disabled="disabled"
      :autocomplete="autocomplete"
      spellcheck="false"
      :aria-invalid="invalid || undefined"
      :aria-describedby="describedBy"
      :class="[
        'ui-input h-input w-full rounded-field border bg-paper pr-12 pl-3.5 text-field text-ink disabled:cursor-not-allowed disabled:opacity-70',
        invalid ? 'border-danger' : 'border-line hover:border-muted/60',
      ]"
    />
    <span
      v-if="indicatorOnly"
      class="absolute inset-y-0 right-3 flex w-5 items-center justify-center"
      aria-hidden="true"
    >
      <img :src="lockIcon" alt="" />
    </span>
    <button
      v-else
      type="button"
      class="absolute inset-y-0 right-0 my-auto flex size-[46px] items-center justify-center rounded-field text-muted hover:text-ink"
      :aria-pressed="revealed"
      :aria-label="revealed ? 'Скрыть пароль' : 'Показать пароль'"
      :disabled="disabled"
      @click="revealed = !revealed"
    >
      <img v-if="!revealed && concealedIcon" :src="concealedIcon" alt="" width="20" height="20" />
      <UiIcon v-else :name="revealed ? 'visibility-off' : 'visibility'" class="size-6" />
    </button>
  </div>
</template>
