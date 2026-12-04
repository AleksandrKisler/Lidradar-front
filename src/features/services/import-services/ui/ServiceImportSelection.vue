<script setup lang="ts">
import type { ServiceImportSelection } from '../model/presentation'

defineProps<{
  view: ServiceImportSelection
  values: Record<string, string>
}>()
const emit = defineEmits<{ choose: [name: string, value: string] }>()
</script>

<template>
  <div class="selection">
    <p class="text-[#495b72]">{{ view.description }}</p>
    <fieldset v-for="field in view.fields" :key="field.name" class="min-w-0">
      <legend class="mb-2 text-xl leading-[26px] font-semibold">{{ field.label }}</legend>
      <div class="overflow-hidden rounded-2xl border border-line">
        <label
          v-for="option in field.options"
          :key="option.value"
          class="flex min-h-14 cursor-pointer items-center gap-3 border-t border-line px-4 py-3 first:border-0 hover:bg-canvas"
        >
          <input
            type="radio"
            class="size-5 shrink-0 accent-brand"
            :name="field.name"
            :value="option.value"
            :checked="values[field.name] === option.value"
            @change="emit('choose', field.name, option.value)"
          />
          <span class="flex min-w-0 flex-col gap-1 wrap-anywhere">
            <span class="font-medium">{{ option.label }}</span>
            <span v-if="option.description" class="text-[15px] text-[#495b72]">
              {{ option.description }}
            </span>
          </span>
        </label>
      </div>
    </fieldset>
    <aside v-if="view.note" class="rounded-2xl bg-panel p-4">
      <p class="font-medium">{{ view.note.title }}</p>
      <p class="mt-1 whitespace-pre-line text-[#495b72]">{{ view.note.description }}</p>
    </aside>
  </div>
</template>

<style scoped>
.selection {
  display: grid;
  gap: 16px;
  max-width: 700px;
  margin-top: 24px;
}
</style>
