<script setup lang="ts">
import { UiButton } from '@/shared/ui'
import readError from './assets/read-error.svg?no-inline'

defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="onboarding-read-error">
    <img class="read-error-illustration" :src="readError" width="192" height="128" alt="" />
    <div class="read-error-copy" role="alert">
      <p class="read-error-category">Загрузка данных</p>
      <h2>Не удалось загрузить данные</h2>
      <p class="read-error-description">
        Проверьте подключение к интернету<br class="hidden md:block" />
        и попробуйте загрузить данные ещё раз.
      </p>
    </div>
    <UiButton type="button" class="read-error-retry" @click="$emit('retry')">
      Повторить загрузку
    </UiButton>
  </div>
</template>

<style scoped>
.onboarding-read-error {
  position: relative;
  display: flex;
  width: 100%;
  max-width: 664px;
  min-height: 310px;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  margin-inline: auto;
  padding: 15px 23px 23px;
  border: 1px solid var(--color-line);
  border-radius: 16px;
  background: var(--color-paper);
}

.read-error-illustration {
  position: absolute;
  inset-block-start: 15px;
  inset-inline-end: 23px;
  width: min(128px, 44%);
  height: auto;
}

.read-error-category {
  min-height: 96px;
  padding-block-start: 16px;
  padding-inline-end: 128px;
  color: #556176;
  font-size: 13px;
  line-height: 20px;
}

h2 {
  color: var(--color-ink);
  font-size: 20px;
  font-weight: 600;
  line-height: 26px;
}

.read-error-description {
  margin-block-start: 12px;
  color: #556176;
  font-size: 15px;
  line-height: 22px;
}

.read-error-retry {
  width: 100%;
  height: 40px;
  margin-block-start: auto;
}

@media (min-width: 768px) {
  .onboarding-read-error {
    min-height: 256px;
    padding-block-start: 23px;
  }

  .read-error-illustration {
    inset-block-start: 47px;
    width: 192px;
  }

  .read-error-copy {
    max-width: calc(100% - 224px);
  }

  .read-error-category {
    min-height: 0;
    margin-block-end: 10px;
    padding: 0;
  }

  .read-error-retry {
    width: 205px;
    height: 46px;
  }
}
</style>
