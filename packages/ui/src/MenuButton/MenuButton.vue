<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import MbIcon from '../Icon/Icon.vue';
import { useCloseRequest } from '../close-request.ts';
import { useSheetDrag } from '../sheet-drag.ts';
import type { IconName } from '../Icon/icons.ts';
import MbKbd from '../Kbd/Kbd.vue';

export interface MenuItem {
  id: string;
  /** Visible text, already translated. */
  label: string;
  disabled?: boolean;
  /** Icon before the label. The slot is reserved in every item, so labels line up. */
  icon?: IconName;
  /** Shortcut shown at the end of the item, as for `MbKbd`. */
  keys?: readonly (readonly string[])[];
  /** The same shortcut for `aria-keyshortcuts`, such as "Alt+ArrowUp". */
  ariaKeys?: string;
  /**
   * Makes the item a `menuitemcheckbox` (an on/off setting) or a `menuitemradio` (one choice of
   * its group). `checked` then says whether it is on, shown as a tick at the end.
   */
  type?: 'checkbox' | 'radio';
  checked?: boolean;
  /** Visible heading of the group this item belongs to. Consecutive items share a group. */
  group?: string;
  /** Destroys or removes something. Put these last; a separator is drawn before the first. */
  danger?: boolean;
}

const props = withDefaults(
  defineProps<{
    items: MenuItem[];
    /**
     * `quiet` is a borderless, compact trigger for dense places such as board cards. Its slot
     * is usually an icon plus a visually hidden name.
     */
    variant?: 'primary' | 'secondary' | 'quiet';
    /** Which edge of the trigger the menu lines up with. `end` suits triggers near the end. */
    align?: 'start' | 'end';
    /** A shortcut that opens the menu, for `aria-keyshortcuts` (the caller listens for it). */
    shortcut?: string;
  }>(),
  { variant: 'secondary', align: 'start', shortcut: undefined },
);

const emit = defineEmits<{ select: [id: string] }>();

const open = ref(false);
const active = ref(-1);
const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLElement>();
/** Set when the menu would leave the window: opens above the trigger, or from its other edge. */
const flip = ref({ block: false, inline: false });
const id = useId();
const triggerId = `${id}-trigger`;
const menuId = `${id}-menu`;

interface Section {
  key: string;
  label?: string;
  labelId: string;
  /** A separator is drawn before every section but the first. */
  items: { item: MenuItem; index: number }[];
}

/** Runs of items with the same group, and the danger items as a section of their own. */
const sections = computed(() => {
  const result: Section[] = [];
  props.items.forEach((item, index) => {
    const key = item.danger ? '\u0000danger' : (item.group ?? '');
    const last = result.at(-1);
    if (last && last.key === key) last.items.push({ item, index });
    else {
      result.push({
        key,
        label: item.danger ? undefined : item.group,
        labelId: `${id}-group-${result.length}`,
        items: [{ item, index }],
      });
    }
  });
  return result;
});

const roleOf = (item: MenuItem) =>
  item.type === 'checkbox'
    ? 'menuitemcheckbox'
    : item.type === 'radio'
      ? 'menuitemradio'
      : 'menuitem';

const enabled = () => props.items.flatMap((item, index) => (item.disabled ? [] : [index]));

function itemElements() {
  return [...(menu.value?.querySelectorAll<HTMLElement>('[data-menu-index]') ?? [])];
}

function focusItem(index: number) {
  active.value = index;
  void nextTick(() =>
    itemElements()
      .find((element) => element.dataset.menuIndex === String(index))
      ?.focus(),
  );
}

/**
 * The menu opens in the top layer, above everything else and clear of any scrolling or
 * clipping ancestor (such as a board that scrolls sideways). Below 40rem it is a bottom sheet;
 * otherwise it is placed by the trigger.
 */
const sheet = ref(false);
const SHEET_QUERY = '(width < 40rem)';
/** Where the menu sits in the window, as logical insets, while it is not a sheet. */
const at = ref<{ block: number; inline: number }>();
const GAP = 4;

function showInTopLayer() {
  try {
    menu.value?.showPopover?.();
  } catch {
    // Already open.
  }
}

/**
 * Puts the open menu below its trigger, lined up with the requested edge, and keeps it inside
 * the window: above the trigger or from its other edge if needed.
 */
function position() {
  const box = menu.value?.getBoundingClientRect();
  const anchor = trigger.value?.getBoundingClientRect();
  if (!open.value || sheet.value || !box || !anchor || !trigger.value) return;
  const width = document.documentElement.clientWidth || window.innerWidth;
  const height = window.innerHeight;
  const rtl = getComputedStyle(trigger.value).direction === 'rtl';
  const block = box.height + anchor.bottom + GAP > height && anchor.top > height - anchor.bottom;
  // Physical left edges for a menu lined up with the trigger's inline start or end.
  const fromStart = rtl ? anchor.right - box.width : anchor.left;
  const fromEnd = rtl ? anchor.left : anchor.right - box.width;
  const fits = (left: number) => left >= 0 && left + box.width <= width;
  const wanted = props.align === 'end' ? fromEnd : fromStart;
  const other = props.align === 'end' ? fromStart : fromEnd;
  const inline = !fits(wanted) && fits(other);
  const left = Math.min(
    Math.max(inline ? other : wanted, GAP),
    Math.max(GAP, width - box.width - GAP),
  );
  const top = block ? Math.max(GAP, anchor.top - GAP - box.height) : anchor.bottom + GAP;
  flip.value = { block, inline };
  at.value = { block: top, inline: rtl ? width - left - box.width : left };
}

function place() {
  flip.value = { block: false, inline: false };
  at.value = undefined;
  sheet.value = globalThis.matchMedia?.(SHEET_QUERY).matches ?? false;
  void nextTick(() => {
    showInTopLayer();
    position();
  });
}

/** Keeps a placed menu with its trigger when anything scrolls or the window resizes. */
function follow() {
  if (!sheet.value) position();
}

function show(at: 'first' | 'last') {
  open.value = true;
  place();
  const candidates = enabled();
  const index = (at === 'first' ? candidates[0] : candidates.at(-1)) ?? 0;
  focusItem(index);
}

function hide(returnFocus: boolean) {
  open.value = false;
  active.value = -1;
  if (returnFocus) trigger.value?.focus();
}

// Back on Android (and Escape) closes the open list, as it would a dialog.
useCloseRequest(open, () => hide(true));

// A sheet can be pulled down by its grab bar to close it.
useSheetDrag(menu, {
  isSheet: () => sheet.value,
  isHandle: (event) => (event.target as Element | null)?.closest('.mb-menu-button__grab') !== null,
  dismiss: () => hide(true),
});

function onTriggerClick() {
  if (open.value) hide(true);
  else show('first');
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    show(event.key === 'ArrowDown' ? 'first' : 'last');
  }
}

function activate(index: number) {
  const item = props.items[index];
  if (!item || item.disabled) return;
  hide(true);
  emit('select', item.id);
}

function move(offset: number) {
  const count = props.items.length;
  focusItem((active.value + offset + count) % count);
}

function onMenuKeydown(event: KeyboardEvent) {
  const { key } = event;
  if (key === 'ArrowDown') move(1);
  else if (key === 'ArrowUp') move(-1);
  else if (key === 'Home') focusItem(0);
  else if (key === 'End') focusItem(props.items.length - 1);
  else if (key === 'Escape') {
    // A surrounding dialog or panel must not close too.
    event.stopPropagation();
    hide(true);
  } else if (key === 'Enter' || key === ' ') activate(active.value);
  else if (key === 'Tab') {
    hide(false);
    return;
  } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    typeahead(key);
  } else return;
  event.preventDefault();
}

function typeahead(char: string) {
  const count = props.items.length;
  const needle = char.toLocaleLowerCase();
  for (let step = 1; step <= count; step++) {
    const index = (active.value + step) % count;
    if (props.items[index]?.label.toLocaleLowerCase().startsWith(needle)) {
      focusItem(index);
      return;
    }
  }
}

/** Pointer and keyboard share one highlight: the item under a moving mouse takes focus. */
function onItemPointermove(event: PointerEvent, index: number) {
  if (event.pointerType === 'mouse' && active.value !== index) focusItem(index);
}

defineExpose({
  /** Opens the menu with focus on its first or last item, as for a keyboard shortcut. */
  show,
});

function onDocumentPointerDown(event: PointerEvent) {
  const target = event.target as Node;
  // A press on a sheet's backdrop is aimed at the menu itself, outside its box.
  if (target === menu.value && sheet.value) {
    const box = menu.value.getBoundingClientRect();
    if (event.clientY < box.top) hide(false);
    return;
  }
  if (!menu.value?.contains(target) && !trigger.value?.contains(target)) hide(false);
}

const SCROLL = { capture: true, passive: true } as const;

function listen(on: boolean) {
  if (on) {
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    document.addEventListener('scroll', follow, SCROLL);
    window.addEventListener('resize', follow);
  } else {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    document.removeEventListener('scroll', follow, SCROLL);
    window.removeEventListener('resize', follow);
  }
}

watch(open, (value) => listen(value));
onBeforeUnmount(() => listen(false));
</script>

<template>
  <div class="mb-menu-button">
    <button
      :id="triggerId"
      ref="trigger"
      type="button"
      :class="['mb-menu-button__trigger', `mb-menu-button__trigger--${variant}`]"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-keyshortcuts="shortcut"
      @click="onTriggerClick"
      @keydown="onTriggerKeydown"
    >
      <slot />
      <svg
        v-if="variant !== 'quiet'"
        class="mb-menu-button__chevron"
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 16 16"
      >
        <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
      </svg>
    </button>
    <ul
      v-if="open"
      :id="menuId"
      ref="menu"
      role="menu"
      popover="manual"
      :style="
        at && !sheet
          ? { insetBlockStart: `${at.block}px`, insetInlineStart: `${at.inline}px` }
          : undefined
      "
      :class="[
        'mb-menu-button__menu',
        `mb-menu-button__menu--${(align === 'end') !== flip.inline ? 'end' : 'start'}`,
        { 'mb-menu-button__menu--above': flip.block, 'mb-menu-button__menu--sheet': sheet },
      ]"
      :aria-labelledby="triggerId"
      @keydown="onMenuKeydown"
    >
      <li v-if="sheet" role="none" aria-hidden="true" class="mb-menu-button__grab"></li>
      <template v-for="(section, number) in sections" :key="number">
        <li v-if="number > 0" role="separator" class="mb-menu-button__separator"></li>
        <li
          :role="section.label ? 'group' : 'none'"
          :aria-labelledby="section.label ? section.labelId : undefined"
          class="mb-menu-button__section"
        >
          <span
            v-if="section.label"
            :id="section.labelId"
            class="mb-menu-button__group-label"
            aria-hidden="true"
            >{{ section.label }}</span
          >
          <ul role="none" class="mb-menu-button__items">
            <li v-for="{ item, index } in section.items" :key="item.id" role="none">
              <button
                type="button"
                :role="roleOf(item)"
                tabindex="-1"
                :class="['mb-menu-button__item', { 'mb-menu-button__item--danger': item.danger }]"
                :data-menu-index="index"
                :aria-checked="item.type ? Boolean(item.checked) : undefined"
                :aria-disabled="item.disabled || undefined"
                :aria-keyshortcuts="item.ariaKeys"
                @click="activate(index)"
                @focus="active = index"
                @pointermove="onItemPointermove($event, index)"
              >
                <span class="mb-menu-button__icon">
                  <MbIcon v-if="item.icon" :name="item.icon" />
                </span>
                <span class="mb-menu-button__label">{{ item.label }}</span>
                <MbKbd v-if="item.keys" class="mb-menu-button__keys" :keys="item.keys" />
                <span v-if="item.type" class="mb-menu-button__tick">
                  <MbIcon v-if="item.checked" name="check" />
                </span>
              </button>
            </li>
          </ul>
        </li>
      </template>
    </ul>
  </div>
</template>

<style scoped>
.mb-menu-button {
  position: relative;
  display: inline-block;
}

.mb-menu-button__trigger {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: var(--mb-space-3) var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color var(--mb-duration-fast),
    border-color var(--mb-duration-fast);
}

.mb-menu-button__chevron {
  flex: none;
  inline-size: 1rem;
  block-size: 1rem;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--mb-color-text-subtle);
}

@media (hover: hover) {
  .mb-menu-button__trigger--secondary:hover {
    background-color: var(--mb-color-hover);
  }

  .mb-menu-button__trigger--primary:hover {
    background-color: var(--mb-color-accent-hover);
  }

  .mb-menu-button__trigger--quiet:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.mb-menu-button__trigger:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.mb-menu-button__trigger--secondary[aria-expanded='true'] {
  background-color: var(--mb-color-pressed);
}

.mb-menu-button__trigger--primary {
  border-color: transparent;
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
}

.mb-menu-button__trigger--primary .mb-menu-button__chevron {
  color: inherit;
}

.mb-menu-button__trigger--quiet {
  justify-content: center;
  min-block-size: var(--mb-control-sm);
  min-inline-size: var(--mb-control-sm);
  padding: 0;
  border-color: transparent;
  border-radius: var(--mb-radius-sm);
  background-color: transparent;
  color: var(--mb-color-text-muted);
}

.mb-menu-button__trigger--quiet[aria-expanded='true'] {
  background-color: var(--mb-color-pressed);
  color: var(--mb-color-text);
}

/* In the top layer, placed by the script beside the trigger (see position()). */
.mb-menu-button__menu {
  position: fixed;
  inset: auto;
  color: inherit;
  box-sizing: border-box;
  min-inline-size: 12rem;
  max-inline-size: min(20rem, calc(100vw - 2 * var(--mb-space-4)));
  max-block-size: min(28rem, 70vh);
  margin: 0;
  padding: 0.25rem;
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-overlay);
  box-shadow: var(--mb-shadow-2);
  overscroll-behavior: contain;
}

/*
 * The bottom sheet (below 40rem): full width at the bottom of the window, above the safe area,
 * with larger items for touch. Long menus scroll inside it.
 */
.mb-menu-button__menu--sheet {
  position: fixed;
  /* A sheet let go of after a short pull springs back. */
  transition: translate var(--mb-duration-fast) var(--mb-ease-standard);
  inset: auto 0 0;
  inline-size: 100%;
  max-inline-size: none;
  max-block-size: calc(100dvh - 2.5rem - env(safe-area-inset-top));
  margin: 0;
  padding-block: 0 max(var(--mb-space-3), env(safe-area-inset-bottom));
  padding-inline: max(var(--mb-space-2), env(safe-area-inset-left))
    max(var(--mb-space-2), env(safe-area-inset-right));
  border-block-end: 0;
  border-inline: 0;
  border-radius: var(--mb-radius-xl) var(--mb-radius-xl) 0 0;
  box-shadow: var(--mb-shadow-3);
  color: var(--mb-color-text);
}

/* The grab bar is drawn, not read; pulling it down closes the sheet. Its hit area is taller
   than the bar. */
.mb-menu-button__grab {
  display: block;
  padding-block: var(--mb-space-2);
  touch-action: none;
  cursor: grab;
}

.mb-menu-button__grab::before {
  display: block;
  inline-size: 2.25rem;
  block-size: 0.25rem;
  margin-inline: auto;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-status-track);
  content: '';
}

.mb-menu-button__menu--sheet::backdrop {
  background-color: rgb(10 17 13 / 0.55);
}

.mb-menu-button__menu--sheet .mb-menu-button__item {
  min-block-size: 3rem;
  font-size: var(--mb-font-size-md);
}

.mb-menu-button__items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.mb-menu-button__group-label {
  display: block;
  padding-block: 0.375rem;
  padding-inline: 0.5rem;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.mb-menu-button__separator {
  block-size: 0;
  margin-block: 0.25rem;
  margin-inline: -0.25rem;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.mb-menu-button__item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: 0.5rem;
  border: 0;
  border-radius: var(--mb-radius-sm);
  background: none;
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  text-align: start;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.mb-menu-button__icon,
.mb-menu-button__tick {
  display: inline-flex;
  flex: none;
  inline-size: 1rem;
  color: var(--mb-color-text-muted);
}

.mb-menu-button__label {
  flex: 1 1 auto;
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.mb-menu-button__keys {
  margin-inline-start: 1rem;
}

.mb-menu-button__tick {
  color: var(--mb-color-accent);
}

.mb-menu-button__item--danger,
.mb-menu-button__item--danger .mb-menu-button__icon {
  color: var(--mb-color-danger);
}

/* One highlight for pointer and keyboard: the focused item, which hover also moves. */
.mb-menu-button__item:focus {
  outline: none;
  background-color: var(--mb-color-hover);
  box-shadow: inset 2px 0 0 var(--mb-color-accent);
}

.mb-menu-button__item:dir(rtl):focus {
  box-shadow: inset -2px 0 0 var(--mb-color-accent);
}

.mb-menu-button__item:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

.mb-menu-button__item[aria-disabled='true'] {
  color: var(--mb-color-text-disabled);
  cursor: not-allowed;
}

.mb-menu-button__item[aria-disabled='true'] .mb-menu-button__icon {
  color: inherit;
}

@media (forced-colors: active) {
  .mb-menu-button__trigger {
    border-color: ButtonText;
  }

  .mb-menu-button__menu {
    border-color: CanvasText;
  }

  .mb-menu-button__separator {
    border-color: CanvasText;
  }

  .mb-menu-button__grab::before {
    background-color: CanvasText;
  }

  .mb-menu-button__item:focus {
    outline: 2px solid Highlight;
  }

  .mb-menu-button__item[aria-disabled='true'] {
    color: GrayText;
  }
}
</style>
