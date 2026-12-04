<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import MbButton from '../Button/Button.vue';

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
    <div class="mb-dialog__body"><slot /></div>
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

.mb-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-6);
}

@media (forced-colors: active) {
  .mb-dialog {
    border-color: CanvasText;
  }
}
</style>
