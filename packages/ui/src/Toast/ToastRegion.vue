<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import MbButton from '../Button/Button.vue';
import MbIconButton from '../IconButton/IconButton.vue';
import MbKbd from '../Kbd/Kbd.vue';
import { dismissToast, toasts, type Toast } from './toast.ts';

/**
 * Where toasts from `toast()` show: a labelled region, usually placed once at the end of `main`.
 * Toasts never take focus; their messages are read through the shared live region instead.
 */
const props = defineProps<{
  /** The region's accessible name, such as "Notifications". */
  label: string;
  /** The accessible name of each toast's close button, such as "Close". */
  closeLabel: string;
}>();

const region = ref<HTMLElement>();
const hovered = ref(false);
const focused = ref(false);
const hidden = ref(typeof document !== 'undefined' && document.visibilityState === 'hidden');
const paused = computed(() => hovered.value || focused.value || hidden.value);

const timers = new Map<number, ReturnType<typeof setTimeout>>();
/** Where focus was before it entered the region, to go back to when the last toast closes. */
let returnFocus: HTMLElement | null = null;

function schedule(toast: Toast) {
  if (toast.duration === undefined || timers.has(toast.id) || paused.value) return;
  timers.set(
    toast.id,
    setTimeout(() => {
      timers.delete(toast.id);
      dismissToast(toast.id);
    }, toast.duration),
  );
}

function clearTimers() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

watch(
  () => toasts.map((t) => t.id),
  (ids) => {
    for (const id of [...timers.keys()]) {
      if (!ids.includes(id)) {
        clearTimeout(timers.get(id));
        timers.delete(id);
      }
    }
    for (const toast of toasts) schedule(toast);
  },
  { immediate: true },
);

// While paused nothing expires; on resume every toast gets its full time again.
watch(paused, (now) => {
  clearTimers();
  if (!now) for (const toast of toasts) schedule(toast);
});

function onVisibility() {
  hidden.value = document.visibilityState === 'hidden';
}
onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('focusin', onDocumentFocusin);
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility);
  document.removeEventListener('focusin', onDocumentFocusin);
  clearTimers();
});

function onFocusin() {
  focused.value = true;
}

/** Remembers the last element focused outside the region, to go back to when toasts close. */
function onDocumentFocusin(event: FocusEvent) {
  const target = event.target as HTMLElement | null;
  if (target && target !== document.body && !region.value?.contains(target)) returnFocus = target;
}

function onFocusout(event: FocusEvent) {
  const to = event.relatedTarget as Node | null;
  if (!to || !region.value?.contains(to)) focused.value = false;
}

/** Closes a toast; if focus was in it, moves focus to the next toast or back where it was. */
async function close(toast: Toast) {
  const hadFocus = region.value
    ?.querySelector(`[data-toast-id="${toast.id}"]`)
    ?.contains(document.activeElement);
  const index = toasts.indexOf(toast);
  dismissToast(toast.id);
  if (!hadFocus) return;
  await nextTick();
  const next = toasts[Math.min(index, toasts.length - 1)];
  const target =
    (next && region.value?.querySelector<HTMLElement>(`[data-toast-id="${next.id}"] button`)) ||
    (returnFocus?.isConnected ? returnFocus : null) ||
    document.querySelector<HTMLElement>('main');
  if (target === document.querySelector('main') && !target?.hasAttribute('tabindex')) {
    target?.setAttribute('tabindex', '-1');
  }
  target?.focus();
  if (!region.value?.contains(document.activeElement)) focused.value = false;
}

async function act(toast: Toast) {
  const run = toast.action?.run;
  await close(toast);
  await run?.();
}

function onKeydown(event: KeyboardEvent, toast: Toast) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  void close(toast);
}
</script>

<template>
  <section
    ref="region"
    class="mb-toast-region"
    :aria-label="props.label"
    @pointerenter="hovered = true"
    @pointerleave="hovered = false"
    @focusin="onFocusin"
    @focusout="onFocusout"
  >
    <TransitionGroup name="mb-toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="mb-toast"
        :class="`mb-toast--${toast.kind}`"
        :data-toast-id="toast.id"
        @keydown="onKeydown($event, toast)"
      >
        <p class="mb-toast-message">{{ toast.message }}</p>
        <MbButton
          v-if="toast.action"
          variant="quiet"
          size="sm"
          class="mb-toast-action"
          :aria-keyshortcuts="toast.action.ariaKeys"
          @click="act(toast)"
        >
          {{ toast.action.label }}
          <MbKbd v-if="toast.action.keys" :keys="toast.action.keys" />
        </MbButton>
        <MbIconButton icon="close" size="sm" :label="props.closeLabel" @click="close(toast)" />
      </div>
    </TransitionGroup>
  </section>
</template>

<style>
.mb-toast-region {
  position: fixed;
  z-index: 900;
  /* An app with its own fixed bar at the bottom sets --mb-toast-offset to that bar's height. */
  inset-block-end: calc(1rem + var(--mb-toast-offset, 0px) + env(safe-area-inset-bottom));
  inset-inline: 1rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  pointer-events: none;
}

.mb-toast {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  box-sizing: border-box;
  min-block-size: 2.5rem;
  max-inline-size: min(30rem, 100%);
  padding-block: 0.25rem;
  padding-inline: 0.75rem 0.25rem;
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-text);
  box-shadow: var(--mb-shadow-2);
  color: var(--mb-color-bg);
  font-size: var(--mb-font-size-sm);
  pointer-events: auto;
}

:root[data-density='comfortable'] .mb-toast {
  min-block-size: 3rem;
}

.mb-toast-message {
  flex: 1 1 auto;
  margin: 0;
  margin-inline-end: 0.5rem;
}

/* Buttons inside the inverted toast take its colours. */
.mb-toast .mb-button,
.mb-toast .mb-kbd {
  color: inherit;
}

.mb-toast .mb-kbd kbd {
  border-color: currentcolor;
  background-color: transparent;
}

@media (hover: hover) {
  .mb-toast .mb-button:hover {
    background-color: color-mix(in srgb, currentcolor 14%, transparent);
  }
}

.mb-toast .mb-button:focus-visible {
  outline-color: var(--mb-color-bg);
}

.mb-toast-action {
  font-weight: 600;
}

.mb-toast-enter-active,
.mb-toast-leave-active {
  transition:
    opacity var(--mb-duration-fast) var(--mb-ease-out),
    transform var(--mb-duration-fast) var(--mb-ease-out);
}

.mb-toast-enter-from,
.mb-toast-leave-to {
  opacity: 0;
  transform: translateY(0.5rem);
}

@media (prefers-reduced-motion: reduce) {
  .mb-toast-enter-from,
  .mb-toast-leave-to {
    transform: none;
  }
}

:root[data-motion='reduced'] .mb-toast-enter-from,
:root[data-motion='reduced'] .mb-toast-leave-to {
  transform: none;
}

:root[data-motion='off'] .mb-toast-enter-active,
:root[data-motion='off'] .mb-toast-leave-active {
  transition: none;
}

@media (forced-colors: active) {
  .mb-toast {
    border: 1px solid CanvasText;
    background-color: Canvas;
    color: CanvasText;
  }
}
</style>
