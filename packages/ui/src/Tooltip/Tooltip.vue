<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { MbKbd } from '../Kbd/index.ts';

const props = withDefaults(
  defineProps<{
    /** The tooltip text, already translated. Never the only place this information lives. */
    text: string;
    /**
     * `describe` (default) adds the text to the trigger's description with
     * `aria-describedby`. `label` is for a trigger whose accessible name already is this text
     * (an icon button): the tooltip only shows it and is hidden from assistive technology.
     */
    mode?: 'describe' | 'label';
    /** An optional shortcut hint after the text; see MbKbd. */
    keys?: readonly (readonly string[])[];
    then?: string;
  }>(),
  { mode: 'describe', keys: undefined, then: undefined },
);

const id = useId();
const wrapper = ref<HTMLElement>();
const tip = ref<HTMLElement>();
const open = ref(false);
const placement = ref<'above' | 'below'>('above');
const position = ref({ top: 0, start: 0 });
let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const trigger = () => wrapper.value?.firstElementChild as HTMLElement | null | undefined;

let placedAt: DOMRect | undefined;

function place() {
  const anchor = trigger()?.getBoundingClientRect();
  placedAt = anchor;
  const box = tip.value?.getBoundingClientRect();
  if (!anchor || !box) return;
  const gap = 6;
  placement.value = anchor.top - box.height - gap < 0 ? 'below' : 'above';
  const top = placement.value === 'above' ? anchor.top - box.height - gap : anchor.bottom + gap;
  const centre = anchor.left + anchor.width / 2 - box.width / 2;
  const left = Math.min(Math.max(4, centre), window.innerWidth - box.width - 4);
  // Positioned from the inline start, so in right-to-left layouts measure from the right.
  const rtl = getComputedStyle(tip.value as HTMLElement).direction === 'rtl';
  position.value = { top, start: rtl ? window.innerWidth - left - box.width : left };
}

function show() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  if (open.value) return;
  open.value = true;
  void nextTick(place);
}

function hide() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  if (!open.value) return;
  open.value = false;
  lastClosed = Date.now();
}

function onPointerEnter(event: PointerEvent) {
  // Not shown on touch: there is no hover, and a long press is for other things.
  if (event.pointerType === 'touch') return;
  clearTimeout(closeTimer);
  const warm = Date.now() - lastClosed < WARM_MS;
  openTimer = setTimeout(show, warm ? 0 : OPEN_DELAY_MS);
}

function onPointerLeave() {
  clearTimeout(openTimer);
  // A short grace period lets the pointer cross onto the tooltip, which then keeps it open.
  closeTimer = setTimeout(hide, 100);
}

function keepOpen() {
  clearTimeout(closeTimer);
}

function onFocusIn(event: FocusEvent) {
  const target = event.target as HTMLElement;
  if (target.matches?.(':focus-visible')) show();
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    // Dismisses the tooltip without moving focus or reaching other Escape handlers.
    event.stopPropagation();
    hide();
  }
}

/** Closes when scrolling moves the trigger away, not for a scroll that ended before it opened. */
function onScroll() {
  if (!open.value) return;
  const now = trigger()?.getBoundingClientRect();
  if (!now || !placedAt || now.top !== placedAt.top || now.left !== placedAt.left) hide();
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') hide();
}

onMounted(() => {
  const element = trigger();
  if (element && props.mode === 'describe') {
    const existing = element.getAttribute('aria-describedby');
    element.setAttribute('aria-describedby', existing ? `${existing} ${id}` : id);
  }
  document.addEventListener('keydown', onDocumentKeydown);
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
});

onBeforeUnmount(() => {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  document.removeEventListener('keydown', onDocumentKeydown);
  window.removeEventListener('scroll', onScroll, { capture: true });
});
</script>

<script lang="ts">
/** Hover delay, and how long after one closes the next opens at once. */
export const OPEN_DELAY_MS = 500;
export const WARM_MS = 300;

/** Shared by every tooltip, so moving along a toolbar shows the next one without a delay. */
let lastClosed = 0;

/** Resets the shared warm-up, for tests. */
export function resetTooltipsForTests(): void {
  lastClosed = 0;
}
</script>

<template>
  <span
    ref="wrapper"
    class="mb-tooltip-anchor"
    @pointerenter="onPointerEnter"
    @pointerleave="onPointerLeave"
    @focusin="onFocusIn"
    @focusout="hide"
    @keydown="onKeydown"
  >
    <slot />
    <span
      :id="id"
      ref="tip"
      role="tooltip"
      class="mb-tooltip"
      :class="`mb-tooltip--${placement}`"
      :hidden="!open"
      :aria-hidden="mode === 'label' ? 'true' : undefined"
      :style="{ insetBlockStart: `${position.top}px`, insetInlineStart: `${position.start}px` }"
      @pointerenter="keepOpen"
      @pointerleave="onPointerLeave"
    >
      {{ text }}
      <MbKbd v-if="keys?.length" :keys="keys" :then="then" />
    </span>
  </span>
</template>

<style>
.mb-tooltip-anchor {
  display: inline-flex;
}

.mb-tooltip {
  position: fixed;
  z-index: 1000;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  box-sizing: border-box;
  max-inline-size: 16rem;
  padding: 0.25rem 0.5rem;
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-text);
  color: var(--mb-color-bg);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  line-height: var(--mb-line-height-xs);
  pointer-events: auto;
}

.mb-tooltip[hidden] {
  display: none;
}

/* Hints inside the inverted tooltip take its colours. */
.mb-tooltip .mb-kbd {
  color: inherit;
}

.mb-tooltip .mb-kbd kbd {
  border-color: currentcolor;
  background-color: transparent;
}

@media (forced-colors: active) {
  .mb-tooltip {
    border: 1px solid CanvasText;
    background-color: Canvas;
    color: CanvasText;
  }
}
</style>
