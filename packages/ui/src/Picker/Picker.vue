<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import MbIcon from '../Icon/Icon.vue';
import { useCloseRequest } from '../close-request.ts';
import { useSheetDrag } from '../sheet-drag.ts';
import { followScroll, insetStyle, placeBeside, showInTopLayer, type Insets } from '../anchored.ts';

export interface PickerOption {
  id: string;
  /** Visible text, already translated. Filtering matches it. */
  label: string;
  /** Secondary text after the label, such as "Agent". Filtering matches it too. */
  description?: string;
  /** Visible heading of the group this option belongs to. Consecutive options share a group. */
  group?: string;
}

/** The id of the "Create …" row. Never used by a real option. */
const CREATE = '\u0000create';
const isCreate = (option: PickerOption) => option.id === CREATE;

const props = withDefaults(
  defineProps<{
    /** What is picked, such as "Status". Names the trigger, the filter field and the list. */
    label: string;
    options: PickerOption[];
    /** Several values can be picked; the popup stays open and shows a footer. */
    multiple?: boolean;
    /** Placeholder of the filter field, such as "Change status…". */
    filterPlaceholder?: string;
    /** Shown when nothing matches, such as "No matches". */
    emptyText: string;
    /** When set and the text matches no option exactly, a last row offers to create it. */
    createLabel?: (query: string) => string;
    /** Footer text for multiple values, such as "2 selected". */
    selectedText?: (count: number) => string;
    /** Footer button that clears every value. */
    clearLabel?: string;
    /** `quiet` is a borderless trigger for rows and property rails. */
    variant?: 'secondary' | 'quiet';
    align?: 'start' | 'end';
    disabled?: boolean;
  }>(),
  {
    multiple: false,
    filterPlaceholder: undefined,
    createLabel: undefined,
    selectedText: undefined,
    clearLabel: undefined,
    variant: 'secondary',
    align: 'start',
  },
);

/** One id, or none, or a list of ids when `multiple`. */
const model = defineModel<string | null | string[]>({ default: null });
const emit = defineEmits<{
  create: [text: string];
  /** The popup closed, whether or not anything was chosen. */
  close: [];
}>();

defineSlots<{
  /** The trigger's content: usually the current value's glyph and text. */
  default(): unknown;
  /** Leading content of an option, such as a status glyph or an avatar. Decorative. */
  option?(props: { option: PickerOption; selected: boolean }): unknown;
}>();

const id = useId();
const triggerId = `${id}-trigger`;
const labelId = `${id}-label`;
const inputId = `${id}-input`;
const listboxId = `${id}-listbox`;
const optionId = (index: number) => `${id}-option-${index}`;

const open = ref(false);
const query = ref('');
const active = ref(-1);
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const input = ref<HTMLInputElement>();
const popup = ref<HTMLElement>();
const listbox = ref<HTMLElement>();
const flip = ref({ block: false, inline: false });

const chosen = computed(
  () =>
    new Set(Array.isArray(model.value) ? model.value : model.value === null ? [] : [model.value]),
);

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();

const matches = computed(() => {
  const needle = fold(query.value.trim());
  if (!needle) return props.options;
  return props.options.filter((option) =>
    fold(`${option.label} ${option.description ?? ''}`).includes(needle),
  );
});

const canCreate = computed(() => {
  const text = query.value.trim();
  return (
    Boolean(props.createLabel && text) &&
    !props.options.some((option) => fold(option.label) === fold(text))
  );
});

/** Every row the active index can point at: the matches, then the create row. */
const rows = computed<PickerOption[]>(() => [
  ...matches.value,
  ...(canCreate.value
    ? [{ id: CREATE, label: props.createLabel!(query.value.trim()) } satisfies PickerOption]
    : []),
]);

interface Section {
  label?: string;
  labelId: string;
  rows: { option: PickerOption; index: number }[];
}

const sections = computed(() => {
  const result: Section[] = [];
  rows.value.forEach((option, index) => {
    const label = option.id === CREATE ? undefined : option.group;
    const last = result.at(-1);
    if (last && last.label === label) last.rows.push({ option, index });
    else result.push({ label, labelId: `${id}-group-${result.length}`, rows: [{ option, index }] });
  });
  return result;
});

const activeDescendant = computed(() =>
  active.value >= 0 && active.value < rows.value.length ? optionId(active.value) : undefined,
);

function setActive(index: number) {
  active.value = index;
  void nextTick(() =>
    listbox.value
      ?.querySelector<HTMLElement>(`#${CSS.escape(optionId(index))}`)
      ?.scrollIntoView?.({ block: 'nearest' }),
  );
}

/**
 * The popup opens in the top layer, above everything else and clear of any scrolling or
 * clipping ancestor. Below 40rem it is a bottom sheet; otherwise it is placed by the trigger.
 */
const sheet = ref(false);
const SHEET_QUERY = '(width < 40rem)';
/** Where the popup sits in the window while it is not a sheet. */
const at = ref<Insets>();

/** Places the open popup beside its trigger (see `placeBeside`). */
function position() {
  if (!open.value || sheet.value || !popup.value || !trigger.value) return;
  ({ flip: flip.value, at: at.value } = placeBeside(trigger.value, popup.value, props.align));
}

function place() {
  flip.value = { block: false, inline: false };
  at.value = undefined;
  sheet.value = globalThis.matchMedia?.(SHEET_QUERY).matches ?? false;
  void nextTick(() => {
    showInTopLayer(popup.value);
    position();
  });
}

/** Keeps a placed popup with its trigger when anything scrolls or the window resizes. */
function follow() {
  if (!sheet.value) position();
}

/**
 * A sheet with a short list (eight options or fewer) keeps the on-screen keyboard down when it
 * opens, so the list is not pushed up out of reach: the filter field has focus as always (arrow
 * keys, typing on a hardware keyboard and screen readers work the same), but with `inputmode`
 * "none" until it is tapped.
 */
const holdKeyboard = ref(false);
const SHORT_LIST = 8;

function show() {
  if (props.disabled) return;
  query.value = '';
  open.value = true;
  place();
  holdKeyboard.value = sheet.value && props.options.length <= SHORT_LIST;
  // Start on the current value, so Enter keeps it and arrows move from it.
  const current = rows.value.findIndex((option) => chosen.value.has(option.id));
  setActive(current >= 0 ? current : rows.value.length > 0 ? 0 : -1);
  void nextTick(() => input.value?.focus());
}

function hide(returnFocus: boolean) {
  if (!open.value) return;
  open.value = false;
  emit('close');
  active.value = -1;
  if (returnFocus) trigger.value?.focus();
}

// Back on Android (and Escape) closes the open list, as it would a dialog.
useCloseRequest(open, () => hide(true));

// A sheet can be pulled down by its grab bar to close it.
useSheetDrag(popup, {
  isSheet: () => sheet.value,
  isHandle: (event) => (event.target as Element | null)?.closest('.mb-picker__grab') !== null,
  dismiss: () => hide(true),
});

function choose(index: number) {
  const option = rows.value[index];
  if (!option) return;
  if (option.id === CREATE) {
    emit('create', query.value.trim());
    query.value = '';
    if (!props.multiple) hide(true);
    return;
  }
  if (props.multiple) {
    const values = [...chosen.value];
    model.value = chosen.value.has(option.id)
      ? values.filter((value) => value !== option.id)
      : [...values, option.id];
    active.value = index;
  } else {
    model.value = option.id;
    hide(true);
  }
}

function clear() {
  model.value = [];
  input.value?.focus();
}

function move(offset: number) {
  const count = rows.value.length;
  if (count === 0) return;
  setActive(
    active.value < 0 ? (offset > 0 ? 0 : count - 1) : (active.value + offset + count) % count,
  );
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    show();
  }
}

function onInputKeydown(event: KeyboardEvent) {
  const { key } = event;
  if (key === 'ArrowDown') move(1);
  else if (key === 'ArrowUp') move(-1);
  else if (key === 'PageDown') setActive(Math.min(rows.value.length - 1, active.value + 10));
  else if (key === 'PageUp') setActive(Math.max(0, active.value - 10));
  else if (key === 'Enter') {
    if (event.isComposing) return;
    choose(active.value);
  } else if (key === 'Escape') {
    // Closes only the picker, not a surrounding dialog.
    event.stopPropagation();
    hide(true);
  } else return;
  event.preventDefault();
}

function onPopupKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && event.target !== input.value) {
    event.preventDefault();
    event.stopPropagation();
    hide(true);
  }
}

function onInput() {
  setActive(rows.value.length > 0 ? 0 : -1);
}

/** Leaving the picker with Tab closes it, without choosing. */
function onFocusout(event: FocusEvent) {
  const to = event.relatedTarget as Node | null;
  if (open.value && to && !root.value?.contains(to)) hide(false);
}

function onDocumentPointerDown(event: PointerEvent) {
  // A press on a sheet's backdrop is aimed at the popup itself, outside its box.
  if (sheet.value && event.target === popup.value) {
    if (event.clientY < popup.value.getBoundingClientRect().top) hide(false);
    return;
  }
  if (!root.value?.contains(event.target as Node)) hide(false);
}

let stopFollowing: (() => void) | undefined;

function listen(on: boolean) {
  stopFollowing?.();
  stopFollowing = undefined;
  if (on) {
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    stopFollowing = followScroll(follow);
  } else document.removeEventListener('pointerdown', onDocumentPointerDown, true);
}

watch(open, (value) => listen(value));
onBeforeUnmount(() => listen(false));

defineExpose({
  /** Opens the popup, as a click on the trigger would; for "Filter by status" and shortcuts. */
  show,
});

const status = computed(() => (open.value && rows.value.length === 0 ? props.emptyText : ''));
</script>

<template>
  <div ref="root" class="mb-picker" @focusout="onFocusout">
    <button
      :id="triggerId"
      ref="trigger"
      type="button"
      :class="['mb-picker__trigger', `mb-picker__trigger--${variant}`]"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-controls="open ? `${id}-popup` : undefined"
      :disabled="disabled"
      @click="open ? hide(true) : show()"
      @keydown="onTriggerKeydown"
    >
      <span :id="labelId" class="mb-visually-hidden">{{ label }}</span>
      <!-- A real space, so the name doesn't run label and value together. -->
      {{ ' ' }}
      <slot />
    </button>
    <div
      v-if="open"
      :id="`${id}-popup`"
      ref="popup"
      role="dialog"
      :aria-labelledby="labelId"
      popover="manual"
      :style="sheet ? undefined : insetStyle(at)"
      :class="[
        'mb-picker__popup',
        `mb-picker__popup--${(align === 'end') !== flip.inline ? 'end' : 'start'}`,
        { 'mb-picker__popup--above': flip.block, 'mb-picker__popup--sheet': sheet },
      ]"
      @keydown="onPopupKeydown"
    >
      <div v-if="sheet" aria-hidden="true" class="mb-picker__grab"></div>
      <label :for="inputId" class="mb-visually-hidden">{{ label }}</label>
      <input
        :id="inputId"
        ref="input"
        v-model="query"
        class="mb-picker__filter"
        type="text"
        role="combobox"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="done"
        aria-autocomplete="list"
        aria-expanded="true"
        :aria-controls="listboxId"
        :aria-activedescendant="activeDescendant"
        :placeholder="filterPlaceholder"
        :inputmode="holdKeyboard ? 'none' : undefined"
        @pointerdown="holdKeyboard = false"
        @input="onInput"
        @keydown="onInputKeydown"
      />
      <ul
        v-show="rows.length > 0"
        :id="listboxId"
        ref="listbox"
        role="listbox"
        class="mb-picker__listbox"
        :aria-labelledby="labelId"
        :aria-multiselectable="multiple || undefined"
        @pointerdown.prevent
      >
        <template v-for="section in sections" :key="section.labelId">
          <li
            :role="section.label ? 'group' : 'none'"
            :aria-labelledby="section.label ? section.labelId : undefined"
            class="mb-picker__section"
          >
            <span
              v-if="section.label"
              :id="section.labelId"
              class="mb-picker__group-label"
              aria-hidden="true"
              >{{ section.label }}</span
            >
            <ul role="none" class="mb-picker__options">
              <li
                v-for="{ option, index } in section.rows"
                :id="optionId(index)"
                :key="option.id"
                role="option"
                :class="[
                  'mb-picker__option',
                  {
                    'mb-picker__option--active': index === active,
                    'mb-picker__option--create': isCreate(option),
                  },
                ]"
                :aria-selected="isCreate(option) ? 'false' : chosen.has(option.id)"
                @click="choose(index)"
                @pointermove="active = index"
              >
                <span v-if="multiple && !isCreate(option)" class="mb-picker__box">
                  <MbIcon v-if="chosen.has(option.id)" name="check" />
                </span>
                <span class="mb-picker__lead">
                  <MbIcon v-if="isCreate(option)" name="plus" />
                  <slot v-else name="option" :option="option" :selected="chosen.has(option.id)" />
                </span>
                <span class="mb-picker__label">{{ option.label }}</span>
                <template v-if="option.description">{{ ' ' }}</template>
                <span v-if="option.description" class="mb-picker__description">{{
                  option.description
                }}</span>
                <span v-if="!multiple && !isCreate(option)" class="mb-picker__tick">
                  <MbIcon v-if="chosen.has(option.id)" name="check" />
                </span>
              </li>
            </ul>
          </li>
        </template>
      </ul>
      <p v-if="rows.length === 0" class="mb-picker__empty" aria-hidden="true">{{ emptyText }}</p>
      <div v-if="multiple && selectedText" class="mb-picker__footer">
        <span>{{ selectedText(chosen.size) }}</span>
        <button
          v-if="clearLabel && chosen.size > 0"
          type="button"
          class="mb-picker__clear"
          @click="clear"
        >
          {{ clearLabel }}
        </button>
      </div>
    </div>
    <p v-if="open" role="status" class="mb-visually-hidden">{{ status }}</p>
  </div>
</template>

<style scoped>
.mb-picker {
  position: relative;
  display: inline-block;
  max-inline-size: 100%;
}

.mb-picker__trigger {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  box-sizing: border-box;
  max-inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  text-align: start;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.mb-picker__trigger--quiet {
  border-color: transparent;
  background-color: transparent;
}

@media (hover: hover) {
  .mb-picker__trigger:hover {
    background-color: var(--mb-color-hover);
  }
}

.mb-picker__trigger[aria-expanded='true'] {
  background-color: var(--mb-color-pressed);
}

.mb-picker__trigger:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.mb-picker__trigger:disabled {
  color: var(--mb-color-text-muted);
  cursor: not-allowed;
}

/* In the top layer, placed beside the trigger by the script (see placeBeside). */
.mb-picker__popup {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 0;
  color: inherit;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  inline-size: 16rem;
  max-inline-size: calc(100vw - 2 * var(--mb-space-4));
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-overlay);
  box-shadow: var(--mb-shadow-2);
  overflow: hidden;
}

/*
 * The bottom sheet (below 40rem): full width at the bottom of the window, above the safe area,
 * with the filter on top and larger options for touch. The list scrolls inside it.
 */
.mb-picker__popup--sheet {
  position: fixed;
  /* A sheet let go of after a short pull springs back. */
  transition: translate var(--mb-duration-fast) var(--mb-ease-standard);
  inset: auto 0 0;
  inline-size: 100%;
  max-inline-size: none;
  max-block-size: calc(100dvh - 2.5rem - env(safe-area-inset-top));
  margin: 0;
  padding-block: 0 env(safe-area-inset-bottom);
  padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  border-block-end: 0;
  border-inline: 0;
  border-radius: var(--mb-radius-xl) var(--mb-radius-xl) 0 0;
  box-shadow: var(--mb-shadow-3);
  color: var(--mb-color-text);
}

/* The grab bar is drawn, not read; pulling it down closes the sheet. Its hit area is taller
   than the bar. */
.mb-picker__grab {
  flex: none;
  padding-block: var(--mb-space-2);
  touch-action: none;
  cursor: grab;
}

.mb-picker__grab::before {
  display: block;
  inline-size: 2.25rem;
  block-size: 0.25rem;
  margin-inline: auto;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-status-track);
  content: '';
}

.mb-picker__popup--sheet::backdrop {
  background-color: rgb(10 17 13 / 0.55);
}

.mb-picker__popup--sheet .mb-picker__filter {
  min-block-size: 3rem;
  padding-inline: var(--mb-space-4);
  font-size: var(--mb-font-size-md);
}

.mb-picker__popup--sheet .mb-picker__listbox {
  flex: 1 1 auto;
  max-block-size: none;
  min-block-size: 0;
  padding-inline: var(--mb-space-2);
}

.mb-picker__popup--sheet .mb-picker__option {
  min-block-size: 3rem;
  font-size: var(--mb-font-size-md);
}

.mb-picker__filter {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: 0.75rem;
  border: 0;
  border-block-end: 1px solid var(--mb-color-hairline);
  background: transparent;
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
}

.mb-picker__filter::placeholder {
  color: var(--mb-color-text-subtle);
  opacity: 1;
}

.mb-picker__filter:focus {
  outline: none;
}

.mb-picker__filter:focus-visible {
  box-shadow: inset 0 -2px 0 var(--mb-color-focus);
}

.mb-picker__listbox {
  max-block-size: min(20rem, 50vh);
  margin: 0;
  padding: 0.25rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
}

.mb-picker__options {
  margin: 0;
  padding: 0;
  list-style: none;
}

.mb-picker__group-label {
  display: block;
  padding-block: 0.375rem;
  padding-inline: 0.5rem;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.mb-picker__option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-inline: 0.5rem;
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
  cursor: pointer;
  user-select: none;
}

.mb-picker__option--active {
  background-color: var(--mb-color-hover);
  box-shadow: inset 2px 0 0 var(--mb-color-accent);
}

.mb-picker__option--active:dir(rtl) {
  box-shadow: inset -2px 0 0 var(--mb-color-accent);
}

.mb-picker__lead,
.mb-picker__tick,
.mb-picker__box {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-inline-size: 1rem;
}

.mb-picker__lead:empty {
  display: none;
}

.mb-picker__box {
  box-sizing: border-box;
  inline-size: 1rem;
  block-size: 1rem;
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-xs);
  color: var(--mb-color-on-accent);
}

.mb-picker__option[aria-selected='true'] .mb-picker__box {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-accent);
}

.mb-picker__box :deep(.mb-icon) {
  inline-size: 0.75rem;
  block-size: 0.75rem;
}

.mb-picker__label {
  flex: 1 1 auto;
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.mb-picker__description {
  flex: none;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.mb-picker__tick {
  color: var(--mb-color-accent);
}

.mb-picker__option--create {
  color: var(--mb-color-text-muted);
}

.mb-picker__empty {
  margin: 0;
  padding: 0.5rem 0.75rem;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-sm);
}

.mb-picker__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  min-block-size: var(--mb-control-md);
  padding-inline: 0.75rem 0.25rem;
  border-block-start: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.mb-picker__clear {
  min-block-size: var(--mb-control-sm);
  padding-inline: 0.5rem;
  border: 0;
  border-radius: var(--mb-radius-sm);
  background: none;
  color: var(--mb-color-link);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

@media (hover: hover) {
  .mb-picker__clear:hover {
    background-color: var(--mb-color-hover);
  }
}

.mb-picker__clear:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

@media (forced-colors: active) {
  .mb-picker__trigger,
  .mb-picker__popup {
    border-color: CanvasText;
  }

  .mb-picker__grab::before {
    background-color: CanvasText;
  }

  .mb-picker__option--active {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }

  .mb-picker__box {
    border-color: CanvasText;
  }

  .mb-picker__option[aria-selected='true'] .mb-picker__box {
    background-color: Highlight;
  }
}
</style>
