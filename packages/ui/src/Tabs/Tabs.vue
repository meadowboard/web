<script setup lang="ts">
import { nextTick, ref, useId } from 'vue';

export interface TabItem {
  /** Stable id, also the slot name of the tab's panel. */
  id: string;
  /** Visible tab text, already translated. */
  label: string;
}

const props = defineProps<{
  tabs: TabItem[];
  /** Accessible name of the tab list, already translated. */
  label: string;
}>();

const selected = defineModel<string>({ required: true });

const base = useId();
const tabId = (id: string) => `${base}-tab-${id}`;
const panelId = (id: string) => `${base}-panel-${id}`;
const tablist = ref<HTMLElement>();

async function select(index: number) {
  const tab = props.tabs[(index + props.tabs.length) % props.tabs.length];
  if (!tab) return;
  selected.value = tab.id;
  await nextTick();
  tablist.value?.querySelector<HTMLElement>(`[id="${tabId(tab.id)}"]`)?.focus();
}

function onKeydown(event: KeyboardEvent) {
  const current = props.tabs.findIndex((tab) => tab.id === selected.value);
  const rtl = tablist.value ? getComputedStyle(tablist.value).direction === 'rtl' : false;
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
  let next: number;
  if (event.key === forward) next = current + 1;
  else if (event.key === backward) next = current - 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = props.tabs.length - 1;
  else return;
  event.preventDefault();
  void select(next);
}
</script>

<template>
  <div class="mb-tabs">
    <div
      ref="tablist"
      role="tablist"
      aria-orientation="horizontal"
      :aria-label="label"
      class="mb-tabs__list"
      @keydown="onKeydown"
    >
      <button
        v-for="(tab, index) in tabs"
        :id="tabId(tab.id)"
        :key="tab.id"
        type="button"
        role="tab"
        class="mb-tabs__tab"
        :aria-selected="tab.id === selected"
        :aria-controls="panelId(tab.id)"
        :tabindex="tab.id === selected ? 0 : -1"
        @click="select(index)"
      >
        {{ tab.label }}
      </button>
    </div>
    <div
      v-for="tab in tabs"
      :id="panelId(tab.id)"
      :key="tab.id"
      role="tabpanel"
      tabindex="0"
      class="mb-tabs__panel"
      :aria-labelledby="tabId(tab.id)"
      :hidden="tab.id !== selected"
    >
      <slot :name="tab.id" />
    </div>
  </div>
</template>

<style scoped>
.mb-tabs__list {
  display: inline-flex;
  gap: var(--mb-space-1);
  max-inline-size: 100%;
  box-sizing: border-box;
  padding: var(--mb-space-1);
  overflow-x: auto;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

.mb-tabs__tab {
  flex: none;
  min-block-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-5);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  background: none;
  color: var(--mb-color-text-muted);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  cursor: pointer;
}

@media (hover: hover) {
  .mb-tabs__tab:hover {
    color: var(--mb-color-text);
  }
}

/* The selected tab is marked by a raised surface, a hairline and weight, not colour alone. */
.mb-tabs__tab[aria-selected='true'] {
  border-color: var(--mb-color-hairline);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
  font-weight: 650;
}

.mb-tabs__tab:focus-visible {
  outline-offset: -2px;
}

.mb-tabs__panel {
  padding-block: var(--mb-space-4);
}

@media (forced-colors: active) {
  .mb-tabs__tab {
    color: ButtonText;
  }

  .mb-tabs__tab[aria-selected='true'] {
    border: 2px solid Highlight;
  }
}
</style>
