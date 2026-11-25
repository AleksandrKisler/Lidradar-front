import { defineAsyncComponent } from 'vue'
/**
 * Общие визуальные примитивы. Не содержат бизнес-правил LidRadar и
 * принимают уже подготовленные подписи.
 */
export { default as UiButton } from './UiButton.vue'
export { default as UiSpinner } from './UiSpinner.vue'
export { default as UiSavedResult } from './UiSavedResult.vue'
export { default as UiIcon } from './UiIcon.vue'
export { default as vnextCloseIcon } from './assets/vnext-close.svg?no-inline'
export { default as vnextClearIcon } from './assets/vnext-clear.svg?no-inline'
export { default as UiGlyph } from './UiGlyph.vue'
export type { GlyphName } from './glyphs'
export { default as UiRingChart } from './UiRingChart.vue'
export type { Ring, RingSegment } from './UiRingChart.vue'
export { RING_TONES } from './ring-tones'
export type { RingTone, RingColors } from './ring-tones'
export type { IconName } from './icons'
export { default as UiField } from './UiField.vue'
export { default as UiInput } from './UiInput.vue'
export { default as UiTextarea } from './UiTextarea.vue'
export { default as UiPasswordInput } from './UiPasswordInput.vue'
export { default as UiSelect } from './UiSelect.vue'
export type { UiSelectOption } from './UiSelect.vue'
export { default as UiAlert } from './UiAlert.vue'
export { default as UiBadge } from './UiBadge.vue'
export { default as UiSkeleton } from './UiSkeleton.vue'
export { default as UiCard } from './UiCard.vue'
export { default as UiEmptyState } from './UiEmptyState.vue'
export { default as UiErrorState } from './UiErrorState.vue'
export { default as UiPageHeader } from './UiPageHeader.vue'
export { default as UiPageIntro } from './UiPageIntro.vue'
export { default as UiDialog, keepTabInside } from './UiDialog.vue'
export { useDialogReturnFocus } from './dialog-return-focus'
export const UiSheetDialog = /* @__PURE__ */ defineAsyncComponent(
  () => import('./UiSheetDialog.vue'),
)
export { default as UiChannelMark } from './UiChannelMark.vue'
export { default as UiAccessDenied } from './UiAccessDenied.vue'
export const UiTooltip = /* @__PURE__ */ defineAsyncComponent(() => import('./UiTooltip.vue'))
export { GLYPHS } from './glyphs'
export { readTimeInput } from './time-input'
