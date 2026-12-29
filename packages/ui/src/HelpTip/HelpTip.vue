<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { followScroll, insetStyle, placeBeside, showInTopLayer, type Insets } from '../anchored.ts';
import { announce } from '../Announcer/index.ts';
import { MbIcon } from '../Icon/index.ts';

/**
 * A small question-mark button that shows a short explanation next to what it explains. Unlike
 * a tooltip it works by touch, keyboard and pointer alike, so it can hold text that is written
 * nowhere else. Never put something a person needs in order to act in here.
 */
const props = defineProps<{
  /** The button's accessible name, already translated, such as "About teams". */
  label: string;
  /** The explanation, already translated. */
  text: string;
}>();

const id = useId();
const root = ref<HTMLElement>();
const button = ref<HTMLButtonElement>();
const panel = ref<HTMLElement>();
const open = ref(false);
const at = ref<Insets>();
/** Opened by a click: it then stays until dismissed, instead of following the pointer. */
let pinned = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let stopFollowing: (() => void) | undefined;

function place() {
  if (button.value && panel.value) at.value = placeBeside(button.value, panel.value, 'start').at;
}

function show() {
  clearTimeout(timer);
  open.value = true;
}

function hide() {
  clearTimeout(timer);
  pinned = false;
  open.value = false;
}

function onClick() {
  // A click on a tip that only hovering opened keeps it open.
  if (open.value && pinned) return hide();
  show();
  pinned = true;
  announce(props.text);
}

function onPointerEnter(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  clearTimeout(timer);
  if (!open.value) timer = setTimeout(show, HOVER_DELAY_MS);
}

function onPointerLeave() {
  clearTimeout(timer);
  // The grace period lets the pointer cross the gap onto the text.
  if (open.value && !pinned) timer = setTimeout(hide, 150);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return;
  // Dismisses only this, not a dialog around it.
  event.preventDefault();
  event.stopPropagation();
  hide();
}

function onFocusOut(event: FocusEvent) {
  if (!root.value?.contains(event.relatedTarget as Node | null)) hide();
}

function onOutside(event: Event) {
  if (!root.value?.contains(event.target as Node | null)) hide();
}

function release() {
  stopFollowing?.();
  stopFollowing = undefined;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKeydown, true);
}

watch(open, async (now) => {
  release();
  if (!now) return;
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKeydown, true);
  stopFollowing = followScroll(place);
  await nextTick();
  showInTopLayer(panel.value);
  place();
});

onBeforeUnmount(() => {
  clearTimeout(timer);
  release();
});
</script>

<script lang="ts">
/** How long the pointer rests on the button before the text shows. */
export const HOVER_DELAY_MS = 300;
</script>

<template>
  <span
    ref="root"
    class="mb-help-tip"
    @pointerenter="onPointerEnter"
    @pointerleave="onPointerLeave"
    @focusout="onFocusOut"
  >
    <button
      ref="button"
      type="button"
      class="mb-help-tip__button"
      :aria-label="label"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="`${id}-text`"
      @click="onClick"
    >
      <MbIcon name="help" />
    </button>
    <!-- Always there, so aria-controls always names an element. -->
    <span :id="`${id}-text`">
      <span
        v-if="open"
        ref="panel"
        popover="manual"
        class="mb-help-tip__text"
        :style="insetStyle(at)"
        >{{ text }}</span
      >
    </span>
  </span>
</template>

<style>
.mb-help-tip {
  display: inline-flex;
  vertical-align: middle;
}

.mb-help-tip__button {
  display: inline-grid;
  place-items: center;
  box-sizing: border-box;
  min-inline-size: var(--mb-control-sm);
  min-block-size: var(--mb-control-sm);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--mb-color-text-subtle);
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.mb-help-tip__button[aria-expanded='true'] {
  color: var(--mb-color-text);
}

@media (hover: hover) {
  .mb-help-tip__button:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.mb-help-tip__button:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: 0;
}

.mb-help-tip__text {
  position: fixed;
  inset: auto;
  z-index: 1000;
  box-sizing: border-box;
  inline-size: max-content;
  max-inline-size: min(22rem, calc(100vw - 1rem));
  margin: 0;
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 0;
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-overlay);
  box-shadow: var(--mb-shadow-2);
  color: var(--mb-color-text);
  font-family: var(--mb-font-text, inherit);
  font-size: var(--mb-font-size-sm);
  font-weight: 400;
  letter-spacing: normal;
  line-height: 1.5;
  text-align: start;
  overflow-wrap: anywhere;
}

@media (prefers-contrast: more) {
  .mb-help-tip__text {
    border: 2px solid var(--mb-color-border);
  }
}

@media (forced-colors: active) {
  .mb-help-tip__text {
    border: 1px solid CanvasText;
    background-color: Canvas;
    color: CanvasText;
  }
}
</style>
