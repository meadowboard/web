<script setup lang="ts">
import { MbIconButton } from '@meadowboard/ui';
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Item, type Project } from '../workspace/index.ts';
import ItemView from './ItemView.vue';
import PeekSplitter from './PeekSplitter.vue';

/**
 * One item beside the list, without leaving it: an `<aside>` landmark at the inline end with
 * the item's reference, a pager through the list's order, "Open full page" and "Close". The
 * body is the item page in its single-column arrangement. Escape inside the panel closes it.
 */
const props = defineProps<{
  project: Project;
  itemId: string;
  /** The ids of the items in the list, in the order the list shows them. */
  order: string[];
}>();
const emit = defineEmits<{
  /** Show another item. */
  go: [id: string];
  /** Close the panel; `refocus` asks for focus to go back to the item's row. */
  close: [refocus: boolean];
}>();
const i18n = useI18n();
const { t } = i18n;
const router = useRouter();
const items = useRecords<Item>('item');

const item = computed(() => items.value.find((i) => i.id === props.itemId));
const reference = computed(() =>
  item.value?.number != null
    ? `${props.project.key}-${item.value.number}`
    : t('items.numberPending'),
);
const index = computed(() => props.order.indexOf(props.itemId));
const previous = computed(() => (index.value > 0 ? props.order[index.value - 1] : undefined));
const next = computed(() =>
  index.value >= 0 && index.value < props.order.length - 1
    ? props.order[index.value + 1]
    : undefined,
);

function openFull() {
  void router.push({
    name: 'item',
    params: { projectKey: props.project.key, itemId: props.itemId },
  });
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  // A field, menu or dialog inside the panel closes first.
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  event.preventDefault();
  emit('close', true);
}
</script>

<template>
  <aside ref="panel" class="peek" :aria-label="t('peek.label', { reference })" @keydown="onKeydown">
    <PeekSplitter class="splitter" />
    <div class="peek-header">
      <span class="reference" translate="no">{{ reference }}</span>
      <div v-if="order.length > 1 && index >= 0" class="pager">
        <MbIconButton
          icon="arrow-up"
          size="sm"
          :label="t('peek.previous')"
          :unavailable="!previous"
          @click="previous && emit('go', previous)"
        />
        <span class="position">{{
          t('peek.position', { index: index + 1, count: order.length })
        }}</span>
        <MbIconButton
          icon="arrow-down"
          size="sm"
          :label="t('peek.next')"
          :unavailable="!next"
          @click="next && emit('go', next)"
        />
      </div>
      <div class="actions">
        <MbIconButton icon="expand" size="sm" :label="t('peek.openFull')" @click="openFull" />
        <MbIconButton
          icon="close"
          size="sm"
          :label="t('peek.close')"
          :keys="[['Esc']]"
          aria-keyshortcuts="Escape"
          @click="emit('close', true)"
        />
      </div>
    </div>
    <div class="peek-body">
      <ItemView :key="itemId" :project-key="project.key" :item-id="itemId" peek />
    </div>
  </aside>
</template>

<style scoped>
.peek {
  position: fixed;
  z-index: 20;
  inset-block: 0;
  inset-inline-end: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  inline-size: var(--mb-peek-width);
  border-inline-start: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-bg);
}

/* Overlaying the list (desktop), the panel floats above it; on a wide screen it sits beside. */
@media (width < 80rem) {
  .peek {
    box-shadow: var(--mb-shadow-2);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .peek {
    animation: peek-in var(--mb-duration-medium) ease-out;
  }
}

@keyframes peek-in {
  from {
    opacity: 0;
    translate: 1rem 0;
  }
}

.peek:dir(rtl) {
  animation-name: peek-in-rtl;
}

@keyframes peek-in-rtl {
  from {
    opacity: 0;
    translate: -1rem 0;
  }
}

.splitter {
  position: absolute;
  z-index: 1;
  inset-block: 0;
  inset-inline-start: -0.375rem;
}

.peek-header {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-2);
  box-sizing: border-box;
  min-block-size: 2.75rem;
  padding-inline: var(--mb-space-4) var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.reference {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}

.pager {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.position {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.actions {
  display: flex;
  gap: var(--mb-space-1);
  margin-inline-start: auto;
}

.peek-body {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--mb-space-5) var(--mb-space-5) var(--mb-space-8);
}

@media (forced-colors: active) {
  .peek {
    border-inline-start: 1px solid CanvasText;
  }
}
</style>
