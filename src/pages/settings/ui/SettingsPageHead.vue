<script setup lang="ts">
import SettingsTabs from './SettingsTabs.vue'

defineProps<{
  title: string
  subtitle?: string
  hideTabs?: boolean
}>()
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 md:gap-5">
    <h1
      class="text-[30px] leading-[38px] font-semibold text-ink md:text-4xl md:leading-[44px] lg:text-[44px] lg:leading-[54px]"
    >
      Настройки
    </h1>
    <SettingsTabs v-if="!hideTabs" />
    <header
      class="flex min-w-0 flex-col gap-[3px] lg:gap-[5px]"
      :class="$slots.aside ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6' : ''"
    >
      <div class="flex items-center gap-2">
        <h2
          data-settings-section-heading
          tabindex="-1"
          class="min-w-0 flex-1 text-[23px] leading-[26px] font-semibold break-words text-ink md:text-[26px] lg:text-[28px] lg:leading-[34px]"
        >
          {{ title }}
        </h2>
        <slot name="action" />
      </div>
      <p
        v-if="subtitle || $slots.subtitle"
        class="text-[15px] leading-[22px] text-[#495b72] lg:text-base lg:text-ink"
        :class="$slots.aside ? 'lg:col-start-1 lg:row-start-2' : ''"
      >
        <slot name="subtitle">{{ subtitle }}</slot>
      </p>
      <div
        v-if="$slots.aside"
        class="hidden min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block"
      >
        <slot name="aside" />
      </div>
    </header>
  </div>
</template>
