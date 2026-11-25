<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Location } from '@/entities/location'
import { UiTooltip } from '@/shared/ui'

const props = defineProps<{ location: Location; selected: boolean; disabled: boolean }>()
const emit = defineEmits<{ select: [trigger: HTMLElement] }>()
const name = ref<HTMLElement>()
const truncated = ref(false)
let observer: ResizeObserver | undefined
function measure() {
  truncated.value = Boolean(name.value && name.value.scrollWidth > name.value.clientWidth)
}
onMounted(() => {
  observer = new ResizeObserver(measure)
  if (name.value) observer.observe(name.value)
  measure()
})
watch(
  () => props.location.name,
  async () => {
    await nextTick()
    measure()
  },
)
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <UiTooltip class="max-w-full min-w-0" :text="location.name" :disabled="!truncated || disabled">
    <template #default="{ describedBy }">
      <button
        type="button"
        class="block h-11 min-w-[83px] max-w-full rounded-xl border px-3 text-[15px] leading-[22px] text-ink hover:bg-[#f0f5fb] focus-visible:outline-2 focus-visible:outline-link disabled:opacity-50"
        :class="selected ? 'border-brand' : 'border-transparent'"
        :aria-pressed="selected"
        :aria-describedby="describedBy"
        :disabled="disabled"
        @click="emit('select', $event.currentTarget as HTMLElement)"
      >
        <span ref="name" class="block truncate">{{ location.name }}</span>
        <span class="sr-only">{{ location.active ? 'Активна' : 'Неактивна' }}</span>
      </button>
    </template>
  </UiTooltip>
</template>
