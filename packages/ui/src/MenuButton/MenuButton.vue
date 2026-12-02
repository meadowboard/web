<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';

export interface MenuItem {
  id: string;
  /** Visible text, already translated. */
  label: string;
  disabled?: boolean;
}

const props = withDefaults(
  defineProps<{
    items: MenuItem[];
    variant?: 'primary' | 'secondary';
  }>(),
  { variant: 'secondary' },
);

const emit = defineEmits<{ select: [id: string] }>();

const open = ref(false);
const active = ref(-1);
const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLElement>();
const id = useId();
const triggerId = `${id}-trigger`;
const menuId = `${id}-menu`;

const enabled = () => props.items.flatMap((item, index) => (item.disabled ? [] : [index]));

function focusItem(index: number) {
  active.value = index;
  void nextTick(() =>
    menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]')[index]?.focus(),
  );
}

function show(at: 'first' | 'last') {
  open.value = true;
  const candidates = enabled();
  const index = (at === 'first' ? candidates[0] : candidates.at(-1)) ?? 0;
  focusItem(index);
}

function hide(returnFocus: boolean) {
  open.value = false;
  active.value = -1;
  if (returnFocus) trigger.value?.focus();
}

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
  else if (key === 'Escape') hide(true);
  else if (key === 'Enter' || key === ' ') activate(active.value);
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

function onDocumentPointerDown(event: PointerEvent) {
  const target = event.target as Node;
  if (!menu.value?.contains(target) && !trigger.value?.contains(target)) hide(false);
}

watch(open, (value) => {
  if (value) document.addEventListener('pointerdown', onDocumentPointerDown, true);
  else document.removeEventListener('pointerdown', onDocumentPointerDown, true);
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown, true));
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
      @click="onTriggerClick"
      @keydown="onTriggerKeydown"
    >
      <slot />
      <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" width="16" height="16">
        <path
          d="M4 6l4 4 4-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
    </button>
    <ul
      v-if="open"
      :id="menuId"
      ref="menu"
      role="menu"
      class="mb-menu-button__menu"
      :aria-labelledby="triggerId"
      @keydown="onMenuKeydown"
    >
      <li v-for="(item, index) in items" :key="item.id" role="none">
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          class="mb-menu-button__item"
          :aria-disabled="item.disabled || undefined"
          @click="activate(index)"
          @focus="active = index"
        >
          {{ item.label }}
        </button>
      </li>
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
  gap: var(--mb-space-2);
  min-block-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-4) var(--mb-space-3);
  border: 2px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.mb-menu-button__trigger--primary {
  border-color: transparent;
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
}

.mb-menu-button__trigger[aria-expanded='true'] svg {
  transform: rotate(180deg);
}

.mb-menu-button__menu {
  position: absolute;
  z-index: 10;
  inset-block-start: calc(100% + var(--mb-space-1));
  inset-inline-start: 0;
  min-inline-size: 12rem;
  max-inline-size: calc(100vw - 2 * var(--mb-space-4));
  margin: 0;
  padding: var(--mb-space-1);
  list-style: none;
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
}

.mb-menu-button__item {
  display: flex;
  align-items: center;
  inline-size: 100%;
  border: 0;
  background: none;
  font: inherit;
  text-align: start;
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-3);
  border-inline-start: 3px solid transparent;
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  cursor: pointer;
}

.mb-menu-button__item:focus {
  outline: none;
  border-inline-start-color: var(--mb-color-accent);
  background-color: var(--mb-color-surface);
}

.mb-menu-button__item:focus-visible {
  outline: 2px solid var(--mb-color-focus);
  outline-offset: -2px;
}

.mb-menu-button__item[aria-disabled='true'] {
  color: var(--mb-color-text-muted);
  cursor: not-allowed;
}

@media (forced-colors: active) {
  .mb-menu-button__item:focus {
    border-inline-start-color: Highlight;
    outline: 2px solid Highlight;
  }

  .mb-menu-button__item[aria-disabled='true'] {
    color: GrayText;
  }
}
</style>
