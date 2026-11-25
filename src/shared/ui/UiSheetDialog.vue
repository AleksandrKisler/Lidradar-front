<script setup lang="ts">
/**
 * Окно-«лист» диалогов подключения (Figma «Подключить Telegram», «Уведомления в Telegram»,
 * «Подробная инструкция»): знак источника слева от заголовка, подзаголовок, прокручиваемое тело и
 * нижняя панель с разделителем. На телефоне занимает весь экран, кнопки панели идут столбцом
 * (основное сверху), знак скрыт; от планшета — карточка по центру с радиусом 24.
 *
 * Ограничение закрытия, начальный фокус и обход Tab по кругу (`keepTabInside`) — как у `UiDialog`.
 */
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import UiIcon from './UiIcon.vue'
import privacyClose from './assets/privacy-close.svg?no-inline'
import vnextClose from './assets/vnext-close.svg?no-inline'
import { useDialogReturnFocus } from './dialog-return-focus'
import { keepTabInside } from './UiDialog.vue'

const props = withDefaults(
  defineProps<{
    title: string
    /** Явно сохраняет V2 тему после телепортации за пределы страницы. */
    vnext?: boolean | undefined
    /** Accepted V2 outlined close control; other consumers keep their own approved variant. */
    outlinedClose?: boolean | undefined
    outlinedCloseSize?: 44 | 46 | undefined
    /** D2 r14: inset mobile form only in the onboarding location step. */
    onboardingLocation?: boolean | undefined
    description?: string | undefined
    /** Ширина карточки от планшета: 640, 760, 960 или 1120 px. */
    size?: 'sm' | 'md' | 'lg' | 'xl' | undefined
    dismissible?: boolean | undefined
    initialFocus?: string | undefined
    /** Без собственной подложки: окно поверх другого окна, подложка которого уже есть. */
    overlay?: boolean | undefined
    /** Пояснение — первой строкой тела, а не под заголовком (формы и подтверждения настроек). */
    descriptionInBody?: boolean | undefined
    /** Пояснение в теле набрано полужирным (вводный абзац формы). */
    descriptionStrong?: boolean | undefined
    /** Кнопки нижней панели делят ширину поровну (диалоги настроек). */
    footerFill?: boolean | undefined
    /** Окно скрыто, но живёт: его перекрывает вложенное окно (подложка остаётся). */
    concealed?: boolean | undefined
    /** На планшете — поля и пояснение как на десктопе (окна шага «Точки и графики»). */
    tabletAsDesktop?: boolean | undefined
    /** Только desktop формы настроек: gap24 после описания, pb24 с сохранением footer. */
    settingsForm?: boolean | undefined
    /** Только полный набор диалогов точки в настройках; остальные consumers сохраняют layout. */
    locationForm?: boolean | undefined
    /** Тот же responsive каркас для форм каталога; остальные consumers прежние. */
    entityForm?: boolean | undefined
    /** Approved notification/team dialogs; opt-in geometry leaves existing consumers unchanged. */
    settingsRedesign?: boolean | undefined
    /** R54 header center is 8px below notification dialogs, without moving the body. */
    teamRedesign?: boolean | undefined
    /** R57 Privacy: full-screen mobile and the accepted centered wide sheet. */
    privacyDesktop?: boolean | undefined
    /** Wide Privacy geometry; its mobile sheet uses the same content and command model. */
    privacyWide?: boolean | undefined
    contentHeight?: number | undefined
    /** Accepted vertical offset for a fixed-height settings dialog; default placement is unchanged. */
    contentOffsetY?: number | undefined
    footerInset?: number | undefined
    returnFocus?: (() => HTMLElement | null) | undefined
    success?: boolean | undefined
    successHeight?: number | undefined
  }>(),
  {
    description: '',
    vnext: false,
    outlinedClose: false,
    outlinedCloseSize: 46,
    onboardingLocation: false,
    size: 'md',
    dismissible: true,
    initialFocus: undefined,
    overlay: true,
    footerFill: false,
    descriptionInBody: false,
    descriptionStrong: false,
    concealed: false,
    tabletAsDesktop: false,
    settingsForm: false,
    locationForm: false,
    entityForm: false,
    settingsRedesign: false,
    teamRedesign: false,
    contentHeight: undefined,
    contentOffsetY: 0,
    footerInset: undefined,
    returnFocus: undefined,
    success: false,
    successHeight: 575,
    privacyDesktop: false,
    privacyWide: false,
  },
)

// An accepted offset must still leave the existing 24px viewport margin on short screens.
const verticalOffset = computed(() => {
  if (!props.contentOffsetY) return undefined
  if (!props.contentHeight) return `${props.contentOffsetY}px`
  const room = `max(0px, calc((var(--vh) - ${props.contentHeight}px) / 2 - 24px))`
  return `clamp(calc(-1 * ${room}), ${props.contentOffsetY}px, ${room})`
})

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ closeAutoFocus: [event: Event] }>()
const restoreFocus = useDialogReturnFocus(open, props.returnFocus)
function closeAutoFocus(event: Event) {
  emit('closeAutoFocus', event)
  restoreFocus(event)
}
const pad = computed(() =>
  props.footerFill
    ? props.tabletAsDesktop
      ? 'px-4 md:px-8'
      : 'px-4 md:px-6 lg:px-8'
    : 'px-6 md:px-8',
)
const widths = { sm: 640, md: 760, lg: 960, xl: 1120 } as const
const formLayout = computed(() => props.locationForm || props.entityForm || props.settingsRedesign)
const viewport = ref<[height: string, top: string]>(['100dvh', '0px'])
onMounted(() => {
  const view = formLayout.value && window.visualViewport
  if (!view) return
  const update = () => {
    viewport.value = [`${view.height}px`, `${view.offsetTop}px`]
  }
  const events = ['resize', 'scroll']
  update()
  events.forEach((event) => view.addEventListener(event, update))
  onBeforeUnmount(() => events.forEach((event) => view.removeEventListener(event, update)))
})

function focusInitial(event: Event): void {
  if (!props.initialFocus) return
  const container = event.target instanceof Element ? event.target : null
  const target = container?.querySelector<HTMLElement>(props.initialFocus)
  if (!target) return
  event.preventDefault()
  target.focus()
}

function guard(event: Event): void {
  if (!props.dismissible) event.preventDefault()
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay
        v-if="overlay"
        class="fixed inset-0 z-40 bg-black/[.17]"
        :style="
          privacyDesktop
            ? { backgroundColor: 'rgb(0 0 0 / 24%)' }
            : entityForm || settingsRedesign
              ? { backgroundColor: 'rgb(29 29 31 / 18%)' }
              : undefined
        "
        @click="entityForm && dismissible && (open = false)"
      />
      <DialogContent
        :class="[
          'fixed inset-0 z-50 flex h-dvh w-full flex-col bg-paper',
          entityForm ? '' : 'shadow-xl',
          'lr-sc',
          vnext ? 'vnext' : '',
          onboardingLocation ? 'lr-sheet-onboarding-location' : '',
          concealed ? 'invisible' : '',
          formLayout ? 'lr-sl md:border md:border-line' : '',
          success ? 'lr-ss' : '',
        ]"
        :style="{
          '--sw': `${widths[size]}px`,
          '--st': settingsRedesign
            ? contentOffsetY
              ? 'calc(50% + var(--s-offset))'
              : '50%'
            : size === 'xl'
              ? 'calc(50% + 52px)'
              : tabletAsDesktop
                ? '50%'
                : 'calc(50% + 2.5rem)',
          '--s-offset': verticalOffset,
          '--sh':
            settingsRedesign && contentHeight
              ? `${contentHeight}px`
              : size === 'xl'
                ? '800px'
                : 'auto',
          '--ss-h': `${successHeight}px`,
          '--vh': viewport[0],
          '--vt': viewport[1],
          borderRadius: teamRedesign
            ? '18px'
            : privacyDesktop
              ? privacyWide
                ? '16px'
                : '0'
              : undefined,
          boxShadow: privacyDesktop ? 'none' : undefined,
        }"
        @escape-key-down="guard"
        @interact-outside="guard"
        @open-auto-focus="focusInitial"
        @close-auto-focus="closeAutoFocus"
        @keydown.capture="keepTabInside"
      >
        <header
          :style="
            privacyDesktop
              ? { alignItems: 'flex-start', padding: privacyWide ? '16px 24px 0' : '16px' }
              : undefined
          "
          :class="[
            settingsRedesign
              ? [
                  'flex shrink-0 items-center justify-between gap-3 pl-4 md:h-[78px] md:pl-6',
                  teamRedesign
                    ? 'h-[70px] pt-2 pr-4 md:pt-4 md:pr-6'
                    : privacyDesktop
                      ? 'md:h-[78px]'
                      : 'h-16 pr-[7px] md:pr-[15px]',
                ]
              : formLayout
                ? 'flex h-16 shrink-0 items-center justify-between gap-4 pl-4 pr-[7px] md:h-auto md:px-8 md:pt-8'
                : [
                    'grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 pt-6 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-y-1',
                    pad,
                    footerFill ? 'md:pt-10' : 'md:pt-8',
                  ],
          ]"
        >
          <span v-if="$slots.mark" class="row-span-2 hidden md:block"><slot name="mark" /></span>
          <DialogTitle
            :class="[
              'min-w-0 font-semibold text-ink',
              teamRedesign
                ? 'text-xl leading-6'
                : vnext
                  ? 'text-[23px] leading-[30px]'
                  : footerFill
                    ? 'text-xl leading-7'
                    : 'text-2xl',
              success ? 'sr-only' : '',
            ]"
            >{{ title }}</DialogTitle
          >
          <DialogDescription v-if="privacyDesktop" class="sr-only">{{
            description
          }}</DialogDescription>
          <DialogClose
            v-if="dismissible || formLayout"
            :disabled="!dismissible"
            :style="
              privacyDesktop
                ? {
                    boxSizing: 'border-box',
                    padding: 0,
                    margin: 0,
                    opacity: dismissible ? undefined : 0.35,
                  }
                : outlinedClose
                  ? { '--lr-close-size': `${outlinedCloseSize}px` }
                  : undefined
            "
            :class="[
              'flex shrink-0 items-center justify-center rounded-full text-muted hover:text-ink',
              outlinedClose
                ? 'lr-outlined-close col-start-2 md:col-start-3'
                : formLayout
                  ? 'h-input w-input'
                  : 'col-start-2 size-8 bg-segment md:col-start-3 mr-1.5 md:mr-[7px]',
              success ? 'ml-auto' : '',
              (formLayout || outlinedClose) && !dismissible ? 'opacity-45' : '',
            ]"
            aria-label="Закрыть"
          >
            <img v-if="outlinedClose" :src="vnextClose" alt="" />
            <UiIcon
              v-else-if="!privacyDesktop"
              name="close"
              :class="formLayout ? 'size-7 rounded-full bg-segment p-1' : 'size-5'"
            />
            <img v-else :src="privacyClose" alt="" width="28" height="28" />
          </DialogClose>
          <DialogDescription
            v-if="description && !descriptionInBody && !privacyDesktop"
            class="col-span-full row-start-2 text-sm text-secondary md:col-span-1 md:col-start-2"
            >{{ description }}</DialogDescription
          >
        </header>
        <div v-if="$slots.toolbar" :class="['shrink-0 pt-[30px]', pad]">
          <slot name="toolbar" />
        </div>
        <div
          class="sheet-body"
          :style="privacyDesktop ? { scrollPaddingBlock: '4px' } : undefined"
          :class="[
            'min-h-0 flex-1 overflow-y-auto',
            settingsRedesign
              ? 'p-4 md:p-6'
              : formLayout
                ? success
                  ? 'flex px-4 text-sm leading-5 font-normal md:px-8 md:pb-3'
                  : 'px-4 py-4 md:px-8 md:py-6'
                : [
                    'pb-6',
                    pad,
                    footerFill ? (tabletAsDesktop ? 'md:pb-6' : 'md:pb-8') : 'md:pb-7',
                    settingsForm ? 'lg:pb-6' : '',
                    $slots.toolbar ? 'pt-4' : 'pt-[22px] md:pt-[30px]',
                  ],
          ]"
        >
          <DialogDescription
            v-if="description && descriptionInBody"
            :class="[
              entityForm && settingsForm ? 'md:pr-4' : '',
              formLayout
                ? 'mb-4 text-sm leading-5 font-normal text-muted md:mb-6'
                : [
                    tabletAsDesktop
                      ? 'mb-4 text-field leading-6 text-muted md:mb-6 md:text-sm md:leading-5'
                      : 'mb-4 text-base leading-6 text-muted lg:text-sm lg:leading-5',
                    settingsForm ? 'lg:mb-6' : '',
                    descriptionStrong
                      ? tabletAsDesktop
                        ? 'font-semibold md:font-normal'
                        : 'font-semibold lg:font-normal'
                      : '',
                  ],
            ]"
            >{{ description }}</DialogDescription
          >
          <slot />
        </div>
        <footer
          v-if="$slots.footer"
          :style="
            settingsRedesign
              ? {
                  paddingInline: footerInset !== undefined ? `${footerInset}px` : undefined,
                  paddingBottom: privacyDesktop ? '16px' : !teamRedesign ? '18px' : undefined,
                }
              : undefined
          "
          :class="[
            'flex shrink-0 flex-col gap-3 border-t md:flex-row md:items-center md:justify-between',
            formLayout ? 'border-line' : 'border-hairline',
            settingsRedesign
              ? 'px-4 py-4 md:px-6'
              : formLayout
                ? 'p-4 md:mx-8 md:px-0 md:pt-6 md:pb-8'
                : [
                    'py-4',
                    footerFill ? (tabletAsDesktop ? 'mx-4 md:mx-8' : 'mx-4 md:mx-6 lg:mx-8') : pad,
                    size === 'xl' ? 'md:py-[13px]' : footerFill ? 'md:pt-6 md:pb-8' : 'md:py-5',
                  ],
          ]"
        >
          <p v-if="$slots.note" class="text-xs text-secondary"><slot name="note" /></p>
          <div
            :style="
              privacyDesktop
                ? { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }
                : undefined
            "
            :class="[
              settingsRedesign
                ? 'flex w-full flex-col-reverse gap-3 md:flex-row md:[&>*]:flex-1'
                : formLayout
                  ? 'flex w-full flex-col-reverse gap-3 md:flex-row md:gap-4 md:[&>*]:flex-1'
                  : [
                      'flex gap-3 md:flex-row',
                      settingsForm ? 'lg:grid lg:grid-cols-2 lg:gap-4' : '',
                      footerFill
                        ? 'flex-col md:w-full md:[&>*]:flex-1'
                        : 'flex-col-reverse md:ml-auto',
                    ],
            ]"
          >
            <slot name="footer" />
          </div>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.lr-sl .lr-outlined-close,
.lr-sc .lr-outlined-close {
  width: var(--lr-close-size, 46px);
  height: var(--lr-close-size, 46px);
  min-width: var(--lr-close-size, 46px);
  min-height: var(--lr-close-size, 46px);
  box-sizing: border-box;
  padding: 0;
  margin: 0;
  border: 1px solid var(--color-control-border, #748298);
  background: white;
}
.lr-sl {
  top: var(--vt);
  height: var(--vh);
}
@media (min-width: 768px) {
  .lr-sc {
    inset: auto;
    left: 50%;
    top: var(--st);
    width: min(100% - 4rem, var(--sw));
    height: var(--sh);
    max-height: calc(100dvh - 8rem);
    translate: -50% -50%;
    border-radius: var(--radius-3xl);
  }
  .lr-sc.vnext {
    border-radius: 24px;
  }
  .lr-sl {
    top: calc(var(--vt) + var(--vh) / 2 + var(--s-offset, 0px));
    border-radius: 18px;
    max-height: calc(var(--vh) - 48px);
  }
  .lr-sl.lr-ss {
    height: var(--ss-h);
  }
  /* Keep the 20px help glyph in place while its transparent hit area is 44px. */
  .lr-sl button:has(img) {
    box-sizing: content-box;
    padding: 12px;
    margin: -12px;
  }
}
</style>

<style>
@media (max-width: 767px) {
  .lr-sheet-onboarding-location {
    inset: 52px 16px auto;
    width: calc(100% - 32px);
    height: auto;
    max-height: calc(100dvh - 104px);
    border: 1px solid var(--color-line);
    border-radius: 24px;
    box-shadow: 0 16px 48px #3c587d1f;
  }
  .lr-sheet-onboarding-location > header {
    height: 48px;
    min-height: 48px;
    align-items: flex-start;
    padding: 18px 20px 0;
  }
  .lr-sheet-onboarding-location .sheet-body {
    padding: 14px 20px 0;
  }
  .lr-sheet-onboarding-location .sheet-body > p:first-child {
    margin-bottom: 14px;
    font-size: 16px;
    line-height: 22px;
  }
  .lr-sheet-onboarding-location > header > button {
    position: absolute;
    top: 10px;
    right: 20px;
    width: 44px;
    height: 44px;
    border: 1px solid var(--color-line);
    border-radius: 9999px;
  }
  .lr-sheet-onboarding-location > header > button svg {
    background: var(--color-paper);
    color: var(--color-ink);
  }
  .lr-sheet-onboarding-location > footer {
    margin-inline: 20px;
    padding-inline: 0;
  }
  .lr-sheet-onboarding-location > footer > div {
    flex-direction: row;
    gap: 12px;
  }
  .lr-sheet-onboarding-location > footer > div > * {
    flex: 1;
  }
}
</style>
