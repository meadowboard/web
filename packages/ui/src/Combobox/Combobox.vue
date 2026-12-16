<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { followScroll, insetStyle, placeBeside, showInTopLayer, type Insets } from '../anchored.ts';

export interface ComboboxOption {
  id: string;
  /** Visible text, already translated. */
  label: string;
  /** Secondary text shown after the label, already translated. */
  description?: string;
  /** Visible heading of the group this option belongs to. Consecutive options share a group. */
  group?: string;
  /**
   * Keys that do the same thing outside the combobox, shown at the end of the option so it is
   * learned (for example "C" or "Ctrl K"). Hidden from screen readers; pass `keyshortcuts` for them.
   */
  shortcut?: string;
  /** The same keys in `aria-keyshortcuts` syntax, for example "Control+K". */
  keyshortcuts?: string;
}

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** Visible label. Required: placeholders are not labels. */
    label: string;
    /** The options that match the current text. The caller filters them. */
    options: ComboboxOption[];
    /** Help text shown under the label. */
    description?: string;
    /** Validation message. Setting it marks the field invalid. */
    error?: string;
    /** Shown instead of the listbox when it is expanded and there are no options. */
    emptyText?: string;
    /** Announced politely when it changes, for example the number of matches. */
    status?: string;
    /** Keeps the listbox always shown, as in a command palette. */
    inline?: boolean;
    disabled?: boolean;
  }>(),
  {
    description: undefined,
    error: undefined,
    emptyText: undefined,
    status: undefined,
    inline: false,
  },
);

const query = defineModel<string>({ default: '' });
defineSlots<{
  /** Decorative content before an option's label: a glyph, an avatar or an icon. */
  leading?(props: { option: ComboboxOption }): unknown;
}>();
/** Modifier keys held while choosing, so a caller can open a choice somewhere else. */
export interface ComboboxModifiers {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}
const emit = defineEmits<{ select: [id: string, modifiers: ComboboxModifiers] }>();

const id = useId();
const inputId = `${id}-input`;
const labelId = `${id}-label`;
const listboxId = `${id}-listbox`;
const descriptionId = `${id}-description`;
const errorId = `${id}-error`;
const describedBy = computed(
  () =>
    [props.description ? descriptionId : null, props.error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined,
);
const optionId = (index: number) => `${id}-option-${index}`;

/** Runs of options with the same `group`, so each group renders under its heading. */
const sections = computed(() => {
  const result: {
    label?: string;
    labelId: string;
    rows: { option: ComboboxOption; index: number }[];
  }[] = [];
  props.options.forEach((option, index) => {
    const last = result.at(-1);
    if (last && last.label === option.group) last.rows.push({ option, index });
    else
      result.push({
        label: option.group,
        labelId: `${id}-group-${result.length}`,
        rows: [{ option, index }],
      });
  });
  return result;
});

const open = ref(false);
const active = ref(-1);
const root = ref<HTMLElement>();
const listbox = ref<HTMLElement>();
const input = ref<HTMLInputElement>();

const expanded = computed(() => props.inline || open.value);
const activeDescendant = computed(() =>
  expanded.value && active.value >= 0 && active.value < props.options.length
    ? optionId(active.value)
    : undefined,
);

function setActive(index: number) {
  active.value = index;
  void nextTick(() => {
    const element = listbox.value?.querySelector<HTMLElement>(`#${CSS.escape(optionId(index))}`);
    element?.scrollIntoView?.({ block: 'nearest' });
  });
}

function expand() {
  if (!props.disabled) open.value = true;
}

function collapse() {
  open.value = false;
  if (!props.inline) active.value = -1;
}

function move(offset: number) {
  const count = props.options.length;
  if (count === 0) return;
  if (active.value < 0) setActive(offset > 0 ? 0 : count - 1);
  else setActive((active.value + offset + count) % count);
}

function choose(index: number, event?: KeyboardEvent | MouseEvent) {
  const option = props.options[index];
  if (!option) return;
  emit('select', option.id, {
    ctrlKey: event?.ctrlKey ?? false,
    metaKey: event?.metaKey ?? false,
    shiftKey: event?.shiftKey ?? false,
  });
  collapse();
}

function onInput() {
  expand();
  active.value = props.inline && props.options.length > 0 ? 0 : -1;
}

function onKeydown(event: KeyboardEvent) {
  const { key, altKey } = event;
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault();
    if (altKey) {
      if (key === 'ArrowDown') expand();
      else collapse();
    } else if (!expanded.value) {
      expand();
    } else {
      move(key === 'ArrowDown' ? 1 : -1);
    }
  } else if (key === 'Enter') {
    if (expanded.value && active.value >= 0) {
      event.preventDefault();
      choose(active.value, event);
    }
  } else if (key === 'Escape') {
    if (props.inline) {
      if (query.value) {
        event.preventDefault();
        event.stopPropagation();
        query.value = '';
      }
    } else if (open.value) {
      event.preventDefault();
      collapse();
    } else if (query.value) {
      event.preventDefault();
      query.value = '';
    }
  } else if (key === 'Tab') {
    collapse();
  }
}

// Keep the active option when it is still there; in inline mode, default to the top match.
watch(
  () => props.options.map((option) => option.id),
  (ids, previous) => {
    const activeId = previous?.[active.value];
    const kept = activeId === undefined ? -1 : ids.indexOf(activeId);
    if (kept >= 0) active.value = kept;
    else active.value = props.inline && ids.length > 0 ? 0 : -1;
  },
  { immediate: true },
);

function onDocumentPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) collapse();
}

watch(open, (value) => {
  if (value) document.addEventListener('pointerdown', onDocumentPointerDown, true);
  else document.removeEventListener('pointerdown', onDocumentPointerDown, true);
});

/**
 * Outside `inline` mode the listbox opens in the top layer, clear of any scrolling or clipping
 * ancestor, as wide as the input: below it, or above it when there is more room there.
 */
const popup = computed(() => !props.inline && expanded.value && props.options.length > 0);
const at = ref<Insets>();
const width = ref<number>();
let stopFollowing: (() => void) | undefined;

function position() {
  if (!popup.value || !listbox.value || !input.value) return;
  width.value = input.value.getBoundingClientRect().width;
  listbox.value.style.inlineSize = `${width.value}px`;
  at.value = placeBeside(input.value, listbox.value, 'start').at;
}

const listboxStyle = computed(() =>
  props.inline
    ? undefined
    : { ...insetStyle(at.value), inlineSize: width.value ? `${width.value}px` : undefined },
);

watch(popup, (value) => {
  stopFollowing?.();
  stopFollowing = undefined;
  if (!value) {
    at.value = undefined;
    return;
  }
  void nextTick(() => {
    showInTopLayer(listbox.value);
    position();
  });
  stopFollowing = followScroll(position);
});

// A shorter or longer list after typing may need to sit somewhere else.
watch(
  () => props.options.length,
  () => {
    if (popup.value) void nextTick(position);
  },
);

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  stopFollowing?.();
});
</script>

<template>
  <div
    ref="root"
    class="mb-combobox"
    :class="{ 'mb-combobox--inline': inline, 'mb-combobox--invalid': error }"
  >
    <label :id="labelId" class="mb-combobox__label" :for="inputId">{{ label }}</label>
    <p v-if="description" :id="descriptionId" class="mb-combobox__description">
      {{ description }}
    </p>
    <input
      v-bind="$attrs"
      :id="inputId"
      ref="input"
      v-model="query"
      class="mb-combobox__input"
      type="text"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      aria-autocomplete="list"
      :aria-expanded="expanded"
      :aria-controls="listboxId"
      :aria-activedescendant="activeDescendant"
      :aria-describedby="describedBy"
      :aria-invalid="error ? 'true' : undefined"
      :disabled="disabled"
      @input="onInput"
      @keydown="onKeydown"
    />
    <p v-if="error" :id="errorId" class="mb-combobox__error">{{ error }}</p>
    <ul
      v-show="expanded && options.length > 0"
      :id="listboxId"
      ref="listbox"
      role="listbox"
      class="mb-combobox__listbox"
      :popover="inline ? undefined : 'manual'"
      :style="listboxStyle"
      :aria-labelledby="labelId"
      @pointerdown.prevent
    >
      <li
        v-for="section in sections"
        :key="section.labelId"
        :role="section.label ? 'group' : 'none'"
        :aria-labelledby="section.label ? section.labelId : undefined"
        class="mb-combobox__section"
      >
        <span
          v-if="section.label"
          :id="section.labelId"
          class="mb-combobox__group-label"
          aria-hidden="true"
          >{{ section.label }}</span
        >
        <ul role="none" class="mb-combobox__options">
          <li
            v-for="{ option, index } in section.rows"
            :id="optionId(index)"
            :key="option.id"
            role="option"
            class="mb-combobox__option"
            :aria-selected="index === active ? 'true' : undefined"
            @click="choose(index, $event)"
            :aria-keyshortcuts="option.keyshortcuts"
            @pointermove="active = index"
          >
            <span v-if="$slots.leading" class="mb-combobox__option-leading" aria-hidden="true">
              <slot name="leading" :option="option" />
            </span>
            <span class="mb-combobox__option-label">{{ option.label }}</span>
            <!-- A real space, so the accessible name doesn't run the two texts together. -->
            <template v-if="option.description">{{ ' ' }}</template>
            <span v-if="option.description" class="mb-combobox__option-description">
              {{ option.description }}
            </span>
            <kbd
              v-if="option.shortcut"
              class="mb-combobox__option-shortcut"
              translate="no"
              aria-hidden="true"
              >{{ option.shortcut }}</kbd
            >
          </li>
        </ul>
      </li>
    </ul>
    <p
      v-if="expanded && options.length === 0 && emptyText"
      role="status"
      class="mb-combobox__empty"
    >
      {{ emptyText }}
    </p>
    <p v-if="status" role="status" class="mb-combobox__status">{{ status }}</p>
  </div>
</template>

<style scoped>
.mb-combobox {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  max-inline-size: 100%;
}

.mb-combobox__label {
  font-weight: 600;
  font-size: var(--mb-font-size-sm);
}

.mb-combobox__description {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mb-combobox__input {
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  inline-size: 100%;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.mb-combobox__input:disabled {
  border-style: dashed;
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  cursor: not-allowed;
}

.mb-combobox--invalid .mb-combobox__input {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.mb-combobox__error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

/* In the top layer, placed below or above the input by the script (see placeBeside). */
.mb-combobox__listbox {
  position: fixed;
  inset: auto;
  color: inherit;
  box-sizing: border-box;
  max-block-size: min(20rem, 60vh);
  margin: 0;
  padding: var(--mb-space-1);
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-overlay);
}

.mb-combobox--inline .mb-combobox__listbox {
  position: static;
  inset: auto;
  /* The listbox is a flex item, where z-index applies even unpositioned. */
  z-index: auto;
  box-shadow: none;
}

/* Options without a group after a group are set apart, so they don't read as its last entries. */
.mb-combobox__section[role='none']:not(:first-child) {
  margin-block-start: var(--mb-space-1);
  padding-block-start: var(--mb-space-1);
  border-block-start: 1px solid var(--mb-color-hairline);
}

.mb-combobox__options {
  margin: 0;
  padding: 0;
  list-style: none;
}

.mb-combobox__group-label {
  display: block;
  padding-block: var(--mb-space-2) var(--mb-space-1);
  padding-inline: var(--mb-space-3);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.mb-combobox__option {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--mb-space-2);
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border-inline-start: 3px solid transparent;
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  cursor: pointer;
  overflow-wrap: anywhere;
}

.mb-combobox__option[aria-selected='true'] {
  border-inline-start-color: var(--mb-color-accent);
  background-color: var(--mb-color-surface);
  outline: 2px solid var(--mb-color-focus);
  outline-offset: -2px;
}

.mb-combobox__option-leading {
  display: inline-flex;
  align-self: center;
  align-items: center;
  justify-content: center;
  inline-size: 1.25rem;
  color: var(--mb-color-text-muted);
}

.mb-combobox__option-shortcut {
  margin-inline-start: auto;
  padding-block: 0.0625rem;
  padding-inline: var(--mb-space-1);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  white-space: nowrap;
}

.mb-combobox__option-description {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mb-combobox__empty {
  margin: 0;
  padding-block: var(--mb-space-2);
  color: var(--mb-color-text-muted);
}

.mb-combobox__status {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

@media (forced-colors: active) {
  .mb-combobox__input {
    border-color: FieldText;
  }

  .mb-combobox--invalid .mb-combobox__input {
    border-color: Mark;
  }

  .mb-combobox__option[aria-selected='true'] {
    border-inline-start-color: Highlight;
    outline-color: Highlight;
  }
}
</style>
