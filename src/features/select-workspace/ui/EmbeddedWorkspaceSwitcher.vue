<script setup lang="ts">
import { computed, ref, useId, useTemplateRef, watch, type CSSProperties } from 'vue'
import { roleLabel, useSessionStore } from '@/entities/session'
import arrowIcon from './assets/arrow.svg?no-inline'
import checkIcon from './assets/check.svg?no-inline'

const props = defineProps<{
  placement: 'sidebar' | 'menu'
  portalTarget: HTMLElement | null
  locationsLabel: string | null
  busy: boolean
  selectWorkspace: (tenantId: string) => Promise<boolean>
}>()

const session = useSessionStore()
const id = useId()
const block = useTemplateRef('block')
const trigger = useTemplateRef('trigger')
const list = useTemplateRef('list')
const popup = useTemplateRef('popup')
const open = ref(false)
const activeId = ref<string | null>(null)
const keyboard = ref(false)
const position = ref<CSSProperties>({})
const multiple = computed(() => session.memberships.length > 1)
const activeIndex = computed(() =>
  session.memberships.findIndex(({ tenantId }) => tenantId === activeId.value),
)
const target = computed(() => (props.placement === 'sidebar' ? 'body' : props.portalTarget))

function close(): void {
  open.value = false
}

function updatePosition(): void {
  const control = trigger.value?.getBoundingClientRect()
  const group = block.value?.getBoundingClientRect()
  if (!control?.width || !group) {
    close()
    return
  }
  const sidebar = block.value?.closest('aside')?.getBoundingClientRect()
  const viewport = document.documentElement
  const phone = props.placement === 'menu' && viewport.clientWidth < 768
  const width = phone ? viewport.clientWidth : 268
  const left = phone
    ? 0
    : Math.min(
        props.placement === 'sidebar' ? (sidebar?.right ?? group.right) + 12 : group.left + 207,
        viewport.clientWidth - width - 8,
      )
  const end = phone ? group.top - 12 : control.top + control.height / 2 + 23
  const bottom = Math.max(8, viewport.clientHeight - Math.max(end, 128))
  position.value = {
    width: `${width}px`,
    left: `${Math.max(0, left)}px`,
    bottom: `${bottom}px`,
    maxHeight: `${viewport.clientHeight - bottom - 8}px`,
  }
}

function show(fromKeyboard: boolean): void {
  if (props.busy || !multiple.value || !target.value) return
  trigger.value?.focus({ preventScroll: true })
  activeId.value = session.tenantId
  keyboard.value = fromKeyboard
  updatePosition()
  open.value = true
}

function toggle(event: MouseEvent): void {
  if (open.value) close()
  else show(event.detail === 0)
}

function select(tenantId: string): void {
  if (props.busy) return
  close()
  if (tenantId !== session.tenantId) void props.selectWorkspace(tenantId)
}

function move(key: string): void {
  const count = session.memberships.length
  if (!count) return
  const index = activeIndex.value < 0 ? 0 : activeIndex.value
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? count - 1
        : (index + (key === 'ArrowDown' ? 1 : -1) + count) % count
  keyboard.value = true
  activeId.value = session.memberships[next]!.tenantId
  const scroll = list.value
  const item = document.getElementById(`${id}-option-${next}`)
  if (!scroll || !item) return
  const bounds = scroll.getBoundingClientRect()
  const row = item.getBoundingClientRect()
  if (row.top < bounds.top) scroll.scrollTop -= bounds.top - row.top
  if (row.bottom > bounds.bottom) scroll.scrollTop += row.bottom - bounds.bottom
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (open.value || !['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  if (!event.repeat) show(true)
}

function onOutsidePointer(event: PointerEvent): void {
  const node = event.target as Node | null
  if (!trigger.value?.contains(node) && !popup.value?.contains(node)) close()
}

function onLayerKeydown(event: KeyboardEvent): void {
  if (!open.value) return
  if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey) {
    // Let the browser or the screen menu move focus from the trigger.
    close()
    return
  }
  const choose = event.key === 'Enter' || event.key === ' '
  const navigate = ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
  if (!choose && !navigate && event.key !== 'Escape') return
  event.preventDefault()
  // The list owns its keys before handlers on the enclosing screen menu.
  event.stopPropagation()
  if (navigate) move(event.key)
  else if (choose) {
    if (!event.repeat && activeId.value) select(activeId.value)
  } else {
    close()
    trigger.value?.focus({ preventScroll: true })
  }
}

watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  document.addEventListener('pointerdown', onOutsidePointer, true)
  window.addEventListener('keydown', onLayerKeydown, true)
  window.addEventListener('resize', updatePosition)
  window.addEventListener('scroll', updatePosition, true)
  onCleanup(() => {
    document.removeEventListener('pointerdown', onOutsidePointer, true)
    window.removeEventListener('keydown', onLayerKeydown, true)
    window.removeEventListener('resize', updatePosition)
    window.removeEventListener('scroll', updatePosition, true)
  })
})
watch([() => props.busy, multiple, target, () => session.tenantId], close)
</script>

<template>
  <div
    v-if="session.membership"
    ref="block"
    class="flex min-w-0 flex-col gap-2 border-t border-line pt-2 text-ink"
  >
    <p :id="`${id}-label`" class="text-sm leading-[22px] font-semibold">Рабочее пространство</p>
    <button
      v-if="multiple"
      ref="trigger"
      type="button"
      role="combobox"
      class="min-h-[46px] min-w-0 self-start text-left text-link"
      :aria-labelledby="`${id}-label ${id}-current`"
      :aria-expanded="open"
      :aria-controls="open ? `${id}-list` : undefined"
      :aria-activedescendant="open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined"
      :aria-disabled="busy || undefined"
      :data-shell-workspace-open="open ? '' : undefined"
      @click="toggle"
      @keydown="onTriggerKeydown"
      @blur="close"
    >
      <span
        class="flex items-center gap-2 border-b-2 border-transparent"
        :class="{ 'border-b-brand': open }"
      >
        <span :id="`${id}-current`" class="text-note leading-[22px] font-semibold break-words">
          {{ session.membership.organizationName }}
        </span>
        <span class="grid size-5 shrink-0 place-items-center"><img :src="arrowIcon" alt="" /></span>
      </span>
    </button>
    <p v-else class="text-note leading-[22px] font-semibold break-words">
      {{ session.membership.organizationName }}
    </p>
    <p v-if="locationsLabel" class="text-note leading-[22px] font-semibold">{{ locationsLabel }}</p>

    <Teleport v-if="open && target" :to="target">
      <div
        ref="popup"
        class="workspace-popup vnext fixed z-[51] flex flex-col gap-1 rounded-2xl bg-white px-2 pt-3 pb-2"
        :class="{ 'max-md:px-[21px]': placement === 'menu' }"
        :style="position"
      >
        <p
          :id="`${id}-list-title`"
          class="px-2.5 pt-0.5 pb-1.5 text-sm leading-[22px] font-semibold max-md:px-2"
        >
          Выберите пространство
        </p>
        <div
          :id="`${id}-list`"
          ref="list"
          role="listbox"
          :aria-labelledby="`${id}-list-title`"
          class="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain"
        >
          <div
            v-for="(item, index) in session.memberships"
            :id="`${id}-option-${index}`"
            :key="item.tenantId"
            role="option"
            :aria-selected="item.tenantId === session.tenantId"
            class="workspace-option flex min-h-[60px] shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 max-md:px-2"
            :class="{ 'workspace-option-active': keyboard && index === activeIndex }"
            @mousedown.prevent
            @click="select(item.tenantId)"
          >
            <span class="min-w-0 flex-1 break-words">
              <span class="workspace-option-name block leading-[22px]">{{
                item.organizationName
              }}</span>
              <span class="block text-meta leading-[22px]">{{ roleLabel(item.role) }}</span>
            </span>
            <span
              v-if="item.tenantId === session.tenantId"
              class="grid size-5 shrink-0 place-items-center"
            >
              <img :src="checkIcon" alt="" />
            </span>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.workspace-popup {
  box-shadow: 0 8px 12px rgb(60 88 125 / 10%);
}
.workspace-option {
  font-size: 15px;
}
.workspace-option:is([aria-selected='true'], :hover) {
  background: #edf4ff;
}
.workspace-option[aria-selected='true'] .workspace-option-name {
  font-size: 16px;
}
.workspace-option-active {
  outline: 2px solid var(--color-brand);
  outline-offset: -2px;
}
</style>
