<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { PEEK_DEFAULT, PEEK_MAX, PEEK_MIN, peekWidth, setPeekWidth } from './peek.ts';

/**
 * The resize handle on the panel's inline-start edge: a focusable separator (APG Window
 * Splitter). Arrows change the width by 1rem, Home and End go to the limits, Enter and a double
 * click reset it. Dragging resizes with a pointer; the arrows are the alternative to dragging.
 */
const { t } = useI18n();

const rtl = () => document.documentElement.dir === 'rtl';
/** In the reading direction, the panel grows toward the start of the line. */
function onKeydown(event: KeyboardEvent) {
  const grow = rtl() ? 'ArrowRight' : 'ArrowLeft';
  const shrink = rtl() ? 'ArrowLeft' : 'ArrowRight';
  let next: number | undefined;
  if (event.key === grow) next = peekWidth.value + 1;
  else if (event.key === shrink) next = peekWidth.value - 1;
  else if (event.key === 'Home') next = PEEK_MIN;
  else if (event.key === 'End') next = PEEK_MAX;
  else if (event.key === 'Enter') next = PEEK_DEFAULT;
  if (next === undefined) return;
  event.preventDefault();
  setPeekWidth(next);
}

const dragging = ref(false);
/** Where the drag started, and the width then: the panel follows the pointer from there. */
let start = { x: 0, width: 0 };
function rootRem(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}
function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return;
  const handle = event.currentTarget as HTMLElement;
  handle.setPointerCapture(event.pointerId);
  start = { x: event.clientX, width: peekWidth.value };
  dragging.value = true;
  event.preventDefault();
}
function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return;
  const moved = (event.clientX - start.x) / rootRem();
  setPeekWidth(start.width + (rtl() ? moved : -moved));
}
function onPointerUp(event: PointerEvent) {
  if (!dragging.value) return;
  dragging.value = false;
  (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
}

const valueText = computed(() => t('peek.width', { width: peekWidth.value }));
</script>

<template>
  <div
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="t('peek.resize')"
    :aria-valuenow="peekWidth"
    :aria-valuemin="PEEK_MIN"
    :aria-valuemax="PEEK_MAX"
    :aria-valuetext="valueText"
    :class="['peek-splitter', { dragging }]"
    @keydown="onKeydown"
    @dblclick="setPeekWidth(PEEK_DEFAULT)"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  ></div>
</template>

<style scoped>
/* A 0.75rem wide target over the panel's edge; the line shows on hover, focus and drag. */
.peek-splitter {
  inline-size: 0.75rem;
  cursor: col-resize;
  touch-action: none;
}

.peek-splitter::after {
  position: absolute;
  inset-block: 0;
  inset-inline-start: calc(50% - 1px);
  inline-size: 2px;
  content: '';
}

.peek-splitter.dragging::after,
.peek-splitter:focus-visible::after {
  background-color: var(--mb-color-accent);
}

@media (hover: hover) {
  .peek-splitter:hover::after {
    background-color: var(--mb-color-accent);
  }
}

.peek-splitter:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

@media (forced-colors: active) {
  .peek-splitter.dragging::after,
  .peek-splitter:focus-visible::after {
    background-color: Highlight;
  }

  @media (hover: hover) {
    .peek-splitter:hover::after {
      background-color: Highlight;
    }
  }
}
</style>
