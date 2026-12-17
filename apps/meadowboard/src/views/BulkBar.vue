<script setup lang="ts">
import { MbButton, MbIconButton, MbPicker } from '@meadowboard/ui';
import { computed, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useDockedEnd } from '../docked-end.ts';
import { toolbarEntry, useRovingToolbar } from './roving-toolbar.ts';
import type { BulkEdit, BulkField } from './bulk-edit.ts';

/**
 * The bar of actions for the selected items: select all, the count, a picker per property,
 * Archive and Clear. It floats at the end of the viewport, after the items it acts on, so it is
 * announced when it appears.
 */
const props = defineProps<{
  bulk: BulkEdit;
  count: number;
  allSelected: boolean;
  someSelected: boolean;
}>();
const emit = defineEmits<{
  toggleAll: [checked: boolean];
  archive: [];
  clear: [];
}>();

const { t } = useI18n();
const id = useId();
const bar = ref<HTMLElement>();

/** The bar's controls, in order: arrow keys move between them. */
const BAR_ITEMS = '.select-all input, .mb-picker__trigger, [data-bulk="clear"]';
useDockedEnd(bar);
useRovingToolbar(bar, BAR_ITEMS);

const pickers: Partial<Record<BulkField, { show: () => void } | null>> = {};
const pickerRef = (field: BulkField) => (picker: unknown) => {
  pickers[field] = picker as { show: () => void } | null;
};

const pickerCommon = computed(() => ({
  variant: 'quiet' as const,
  modelValue: null,
  filterPlaceholder: t('item.picker.find'),
  emptyText: t('items.filter.noMatches'),
}));

/** The pickers in the bar's order, with their names. */
const FIELDS: { field: BulkField; label: string }[] = [
  { field: 'status', label: 'items.bulk.status' },
  { field: 'priority', label: 'items.bulk.priority' },
  { field: 'assignee', label: 'items.bulk.assignee' },
  { field: 'labels', label: 'items.bulk.labels' },
  { field: 'cycle', label: 'items.bulk.cycle' },
  { field: 'release', label: 'items.bulk.release' },
  { field: 'move', label: 'items.bulk.move' },
];

defineExpose({
  /** The bar itself, so F6 can tell whether focus is in it. */
  element: bar,
  /** Opens a property's picker, for the S, A, P, L, Shift+C and Shift+M shortcuts. */
  show: (field: BulkField) => pickers[field]?.show(),
  /** Moves focus into the bar, to the control used last. */
  focus: () => toolbarEntry(bar.value)?.focus(),
});
</script>

<template>
  <div ref="bar" class="bulk" role="toolbar" :aria-label="t('items.bulk.label')">
    <div class="select-all">
      <input
        :id="`${id}-all`"
        type="checkbox"
        :checked="props.allSelected"
        :indeterminate="props.someSelected"
        @change="emit('toggleAll', ($event.target as HTMLInputElement).checked)"
      />
      <label :for="`${id}-all`">{{ t('items.bulk.selectAll') }}</label>
    </div>
    <p class="count">{{ t('items.bulk.selected', { count: props.count }) }}</p>
    <!-- On a phone the actions stay on one line and scroll sideways. -->
    <div class="bulk-actions">
      <template v-for="{ field, label } in FIELDS" :key="field">
        <MbPicker
          v-if="bulk.shows(field)"
          v-bind="pickerCommon"
          :label="t(label)"
          :options="bulk.options[field].value"
          :ref="pickerRef(field)"
          :data-bulk="field"
          @update:model-value="bulk.apply[field]"
        >
          <span aria-hidden="true">{{ t(label) }}</span>
          <template v-if="field === 'labels'" #option="{ option }">
            <span
              v-if="bulk.labelColor(option)"
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${bulk.labelColor(option)})` }"
            ></span>
          </template>
        </MbPicker>
      </template>
      <MbButton
        variant="quiet"
        size="sm"
        icon="archive"
        data-bulk="archive"
        aria-keyshortcuts="Backspace"
        @click="emit('archive')"
      >
        {{ t('items.bulk.archive') }}
      </MbButton>
    </div>
    <MbIconButton
      icon="close"
      size="sm"
      :label="t('items.bulk.clear')"
      :keys="[['Esc']]"
      aria-keyshortcuts="Escape"
      data-bulk="clear"
      @click="emit('clear')"
    />
  </div>
</template>

<style scoped>
.swatch {
  flex: none;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
}

/* Floats at the end of the viewport while something is selected, above the phone's bottom bar. */
.bulk {
  position: sticky;
  inset-block-end: calc(var(--mb-space-4) + env(safe-area-inset-bottom, 0px));
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  inline-size: fit-content;
  max-inline-size: 100%;
  box-sizing: border-box;
  margin-block-start: var(--mb-space-4);
  margin-inline: auto;
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-4) var(--mb-space-1);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background: var(--mb-color-overlay);
  box-shadow: var(--mb-shadow-2);
}

.bulk-actions {
  display: contents;
}

@media (width < 40rem) {
  /*
   * One line: the select-all box (its label kept for assistive technology), the count, the
   * actions scrolling sideways, and Clear.
   */
  .bulk {
    /* Clear of the bottom bar's raised New item button, which stands 0.875rem above it. */
    inset-block-end: calc(
      var(--mb-bottom-bar-height, 0px) + var(--mb-space-6) + env(safe-area-inset-bottom, 0px)
    );
    flex-wrap: nowrap;
    inline-size: 100%;
    padding-inline-start: var(--mb-space-3);
    border-radius: var(--mb-radius-pill);
  }

  .select-all label {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .bulk .count {
    flex: none;
  }

  .bulk-actions {
    display: flex;
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .bulk-actions::-webkit-scrollbar {
    display: none;
  }
}

.select-all {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  font-size: var(--mb-font-size-sm);
}

.bulk input[type='checkbox'] {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.bulk .count {
  margin: 0;
  padding-inline-end: var(--mb-space-2);
  border-inline-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}

.bulk input[type='checkbox']:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}
</style>
