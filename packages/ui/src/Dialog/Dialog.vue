<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import MbButton from '../Button/Button.vue';
import { useSheetDrag } from '../sheet-drag.ts';

defineProps<{
  /** Visible heading; also the dialog's accessible name. */
  title: string;
  /** Optional text read when the dialog opens. */
  description?: string;
  /** Accessible name of the close button, already translated. */
  closeLabel: string;
}>();

const open = defineModel<boolean>('open', { default: false });

const dialog = ref<HTMLDialogElement>();
const closeButton = ref<InstanceType<typeof MbButton>>();
const id = useId();
const titleId = `${id}-title`;
const descriptionId = `${id}-description`;
let returnFocus: HTMLElement | null = null;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function initialFocusTarget(el: HTMLDialogElement): HTMLElement | null {
  return (
    el.querySelector<HTMLElement>('[autofocus]') ??
    el.querySelector<HTMLElement>(
      `.mb-dialog__body :is(${FOCUSABLE}), .mb-dialog__actions :is(${FOCUSABLE})`,
    ) ??
    (closeButton.value?.$el as HTMLElement | undefined) ??
    null
  );
}

async function show() {
  const el = dialog.value;
  if (!el || el.open) return;
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  el.showModal();
  await nextTick();
  initialFocusTarget(el)?.focus();
}

function hide() {
  const el = dialog.value;
  if (!el?.open) return;
  el.close();
  if (returnFocus?.isConnected) returnFocus.focus();
  returnFocus = null;
}

watch(open, (value) => (value ? show() : hide()), { flush: 'post' });
onMounted(() => {
  if (open.value) void show();
});
onBeforeUnmount(hide);

/*
 * A body that scrolls (on narrow screens only the body does) but holds no control could not be
 * scrolled from the keyboard. Then it becomes a focusable region named by the title.
 */
const body = ref<HTMLElement>();
const scrollable = ref(false);
function measure() {
  const el = body.value;
  if (!el) return;
  const overflows = el.scrollHeight > el.clientHeight + 1;
  const hasControl = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].some((node) => node !== el);
  scrollable.value = overflows && !hasControl;
}
let resizes: ResizeObserver | undefined;
let changes: MutationObserver | undefined;
onMounted(() => {
  if (!body.value) return;
  if (typeof ResizeObserver === 'function') {
    resizes = new ResizeObserver(measure);
    resizes.observe(body.value);
  }
  if (typeof MutationObserver === 'function') {
    changes = new MutationObserver(measure);
    changes.observe(body.value, { childList: true, subtree: true });
  }
});
onBeforeUnmount(() => {
  resizes?.disconnect();
  changes?.disconnect();
});

/** Wraps Tab at the ends so focus never leaves for the browser's own UI. */
function onKeydown(event: KeyboardEvent) {
  const el = dialog.value;
  if (event.key !== 'Tab' || !el) return;
  const focusable = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (node) => node.offsetParent !== null || node === document.activeElement,
  );
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function requestClose() {
  open.value = false;
}

// Below 40rem the dialog is a sheet that can be pulled down by its grab bar or header.
useSheetDrag(dialog, {
  isSheet: () => globalThis.matchMedia?.('(width < 40rem)').matches ?? false,
  isHandle: (event) =>
    (event.target as Element | null)?.closest('.mb-dialog__grab, .mb-dialog__header') !== null,
  dismiss: requestClose,
});
</script>

<template>
  <dialog
    ref="dialog"
    class="mb-dialog"
    :aria-labelledby="titleId"
    :aria-describedby="description ? descriptionId : undefined"
    @cancel.prevent="requestClose"
    @keydown="onKeydown"
  >
    <span class="mb-dialog__grab" aria-hidden="true"></span>
    <div class="mb-dialog__header">
      <h2 :id="titleId" class="mb-dialog__title">{{ title }}</h2>
      <MbButton
        ref="closeButton"
        variant="secondary"
        :aria-label="closeLabel"
        @click="requestClose"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" focusable="false">
          <path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </MbButton>
    </div>
    <p v-if="description" :id="descriptionId" class="mb-dialog__description">{{ description }}</p>
    <div
      ref="body"
      class="mb-dialog__body"
      :tabindex="scrollable ? 0 : undefined"
      :role="scrollable ? 'region' : undefined"
      :aria-labelledby="scrollable ? titleId : undefined"
    >
      <slot />
    </div>
    <div v-if="$slots.actions" class="mb-dialog__actions"><slot name="actions" /></div>
  </dialog>
</template>

<style scoped>
.mb-dialog {
  box-sizing: border-box;
  inline-size: min(36rem, calc(100vw - 2 * var(--mb-space-4)));
  max-block-size: calc(100dvh - 2 * var(--mb-space-4));
  padding: var(--mb-space-6);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-overlay);
  color: var(--mb-color-text);
  overflow: auto;
}

.mb-dialog::backdrop {
  background-color: rgb(10 17 13 / 0.55);
  backdrop-filter: blur(2px);
}

.mb-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--mb-space-3);
}

.mb-dialog__title {
  margin: 0;
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-xl);
  font-weight: 700;
  letter-spacing: -0.03em;
  align-self: center;
}

.mb-dialog__description {
  margin-block: var(--mb-space-2) 0;
  color: var(--mb-color-text-muted);
}

.mb-dialog__body {
  margin-block-start: var(--mb-space-4);
}

.mb-dialog__body:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: 2px;
}

.mb-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-6);
}

/* The grab bar only shows on a sheet; it is decorative. */
.mb-dialog__grab {
  display: none;
}

/*
 * Below 40rem the dialog is a bottom sheet: full width, docked to the bottom above the safe
 * area, with rounded top corners and a grab bar. Long content scrolls inside it, and the
 * actions stay in view at its bottom edge.
 */
@media (width < 40rem) {
  .mb-dialog {
    inline-size: 100%;
    /* A sheet let go of after a short pull springs back. */
    transition: translate var(--mb-duration-fast) var(--mb-ease-standard);
    max-inline-size: none;
    max-block-size: calc(100dvh - 2.5rem - env(safe-area-inset-top));
    margin-block: auto 0;
    margin-inline: 0;
    padding-block: 0 max(var(--mb-space-4), env(safe-area-inset-bottom));
    padding-inline: max(var(--mb-space-4), env(safe-area-inset-left))
      max(var(--mb-space-4), env(safe-area-inset-right));
    border-block-end: 0;
    border-inline: 0;
    border-start-start-radius: var(--mb-radius-xl);
    border-start-end-radius: var(--mb-radius-xl);
    border-end-start-radius: 0;
    border-end-end-radius: 0;
    overscroll-behavior: contain;
  }

  /* Pulling the grab bar or the header down closes the sheet; the grab bar's hit area is
     taller than the bar. */
  .mb-dialog__grab {
    display: block;
    flex: none;
    padding-block: var(--mb-space-2);
    touch-action: none;
    cursor: grab;
  }

  .mb-dialog__grab::before {
    display: block;
    inline-size: 2.25rem;
    block-size: 0.25rem;
    margin-inline: auto;
    border-radius: var(--mb-radius-pill);
    background-color: var(--mb-color-status-track);
    content: '';
  }

  .mb-dialog__header {
    touch-action: none;
  }

  /* Only the body scrolls, so the header and the actions stay in view and nothing slides
     under them. */
  .mb-dialog[open] {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .mb-dialog__body {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .mb-dialog__actions {
    flex: none;
    margin-block-start: var(--mb-space-4);
  }
}

@media (forced-colors: active) {
  .mb-dialog {
    border-color: CanvasText;
  }

  .mb-dialog__grab::before {
    background-color: CanvasText;
  }
}
</style>
