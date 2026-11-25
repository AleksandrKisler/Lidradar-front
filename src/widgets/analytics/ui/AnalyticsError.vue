<script setup lang="ts">
/** Local analytical read error; the caller owns the query and its retry. */
import { computed } from 'vue'
import { describeError, isApiError } from '@/shared/api'
import { UiButton } from '@/shared/ui'
import loadError from './assets/load-error.svg?no-inline'

const props = withDefaults(
  defineProps<{
    error: unknown
    title: string
    description?: string
    embedded?: boolean
  }>(),
  {
    description: 'Проверьте соединение и повторите загрузку этого блока.',
    embedded: false,
  },
)
const emit = defineEmits<{ retry: [] }>()
const message = computed(() => {
  if (isApiError(props.error) && [400, 401, 403, 404, 429].includes(props.error.httpStatus))
    return describeError(props.error).description
  return props.description
})
</script>

<template>
  <div role="alert" class="analytics-error" :class="{ 'analytics-error-card': !embedded }">
    <img :src="loadError" alt="" width="192" height="128" class="load-error-illustration" />
    <component :is="embedded ? 'h3' : 'h2'">{{ title }}</component>
    <p>{{ message }}</p>
    <UiButton variant="secondary" class="w-[240px] max-w-full" @click="emit('retry')"
      >Повторить</UiButton
    >
  </div>
</template>

<style scoped>
.analytics-error {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 16px;
  color: var(--color-ink);
}
.analytics-error-card {
  padding: 24px;
  background: var(--color-paper);
}
h2,
h3 {
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
}
p {
  font-size: 14px;
  line-height: 20px;
}
.analytics-error {
  position: relative;
  min-height: 180px;
  padding: 20px;
  padding-right: 232px;
}
.analytics-error-card {
  border: 0;
  border-radius: 24px;
  box-shadow: 0 4px 16px #3c587d0d;
}
.load-error-illustration {
  position: absolute;
  right: 20px;
  top: 50%;
  transform: translateY(-50%);
}
@media (max-width: 1199px) {
  .analytics-error {
    padding-right: 20px;
    padding-bottom: 148px;
  }
  .load-error-illustration {
    top: auto;
    bottom: 8px;
    transform: none;
  }
}
</style>
