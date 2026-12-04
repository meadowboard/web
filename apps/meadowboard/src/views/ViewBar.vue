<script setup lang="ts">
import {
  announce,
  MbIcon,
  MbIconButton,
  MbMenuButton,
  MbPicker,
  type MenuItem,
  type PickerOption,
} from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { isTyping } from '../undo.ts';
import type { Project, Status } from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import { cycleDates } from './cycles.ts';
import {
  NO_CYCLE,
  PRIORITY_OPTIONS,
  UNASSIGNED,
  useItemFilters,
  type ListField,
} from './item-filters.ts';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';

/**
 * The bar above a project's list or board: a Filter menu that adds a filter, one chip per active
 * filter (its body opens a picker, its "×" removes it), Clear, and for the list a Display menu
 * with the order. Filters and order live in the URL through `useItemFilters`.
 */
const props = defineProps<{
  project: Project;
  statuses: Status[];
  /** The list filters by status; the board shows statuses as columns. */
  withStatus?: boolean;
  /** The Display menu's items and the chosen one; left out on the board. */
  display?: MenuItem[];
}>();
const emit = defineEmits<{ cleared: []; display: [id: string] }>();

const i18n = useI18n();
const { t } = i18n;
const id = useId();

const {
  fields,
  values,
  setValues,
  setQuery,
  search,
  cycles,
  labels,
  assigneeGroups,
  actorById,
  filtering,
  clearFilters,
} = useItemFilters(() => props.project, { withStatus: props.withStatus });

const FIELD_ICONS: Record<ListField | 'q', MenuItem['icon']> = {
  q: 'search',
  status: 'roadmap',
  assignee: 'people',
  priority: 'arrow-up',
  label: 'label',
  cycle: 'cycle',
};
const fieldName = (field: ListField | 'q') =>
  t(field === 'q' ? 'items.filter.titleField' : `items.filter.field.${field}`);

/** Fields the person just added from the Filter menu and has not given a value yet. */
const pending = ref(new Set<ListField | 'q'>());

const options = computed<Record<ListField, PickerOption[]>>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return {
    status: props.statuses.map((status) => ({ id: status.id, label: statusName(i18n, status) })),
    assignee: [
      { id: UNASSIGNED, label: t('item.unassigned') },
      ...assigneeGroups.value.flatMap((group) =>
        group.actors.map((actor) => ({
          id: actor.id,
          label: actor.display_name,
          group: t(`item.assigneeGroup.${group.kind}`),
        })),
      ),
    ],
    priority: PRIORITY_OPTIONS.map((value) => ({
      id: value,
      label: t('items.priority', { priority: value }),
    })),
    label: labels.value
      .toSorted((a, b) => collator.compare(a.name, b.name))
      .map((label) => ({ id: label.id, label: label.name })),
    cycle: [
      { id: NO_CYCLE, label: t('items.filter.noCycle') },
      ...cycles.value.map((cycle) => ({
        id: cycle.id,
        label: cycle.name,
        description: cycleDates(i18n, cycle),
      })),
    ],
  };
});

/** Fields with a filter to offer: each needs something to choose from. */
const offered = computed(() =>
  fields.value
    .filter((field) => field !== 'cycle' || cycles.value.length > 0 || values(field).length > 0)
    .filter((field) => field !== 'label' || labels.value.length > 0 || values(field).length > 0),
);

const chips = computed(() =>
  fields.value.filter((field) => values(field).length > 0 || pending.value.has(field)),
);
const titleChip = computed(() => search.value !== '' || pending.value.has('q'));

/** The id of the Filter menu's last item, which clears every filter. */
const CLEAR = 'clear';

const filterItems = computed<MenuItem[]>(() => [
  { id: 'q', label: fieldName('q'), icon: FIELD_ICONS.q },
  ...offered.value.map((field) => ({
    id: field,
    label: fieldName(field),
    icon: FIELD_ICONS[field],
  })),
  ...(filtering.value
    ? [{ id: CLEAR, label: t('items.filter.clear'), icon: 'close' as const }]
    : []),
]);

/** "In progress", "In progress or In review", or "3 statuses". */
function summary(field: ListField): string {
  const chosen = values(field);
  if (chosen.length === 0) return t('items.filter.any');
  if (chosen.length > 2) return t(`items.filter.count.${field}`, { count: chosen.length });
  // In the picker's order (workflow order for statuses), not the order they were picked.
  const names = options.value[field]
    .filter((option) => chosen.includes(option.id))
    .map((option) => option.label);
  return new Intl.ListFormat(formattingLocale(i18n.locale.value), { type: 'disjunction' }).format(
    names,
  );
}

const pickers = ref<Partial<Record<ListField, { show(): void }>>>({});
const bar = ref<HTMLElement>();
const filterMenu = ref<{ show(at?: 'first' | 'last'): void }>();
const titleInput = ref<HTMLInputElement>();

async function addFilter(field: string) {
  if (field === CLEAR) {
    await clear();
    return;
  }
  const key = field as ListField | 'q';
  pending.value = new Set(pending.value).add(key);
  await nextTick();
  if (key === 'q') titleInput.value?.focus();
  else pickers.value[key]?.show();
}

function settle(field: ListField | 'q') {
  if (!pending.value.has(field)) return;
  const next = new Set(pending.value);
  next.delete(field);
  pending.value = next;
}

/** Keeps the chip while its picker is open, even when its last value is taken off. */
function onPick(field: ListField, next: string | string[] | null) {
  const list = Array.isArray(next) ? next : next === null ? [] : [next];
  if (list.length === 0) pending.value = new Set(pending.value).add(field);
  void setValues(field, list);
}

function onPickerClose(field: ListField) {
  settle(field);
}

/** Removes a filter, says so, and moves focus to the next chip or the Filter button. */
async function remove(field: ListField | 'q') {
  const chipsBefore = [...(bar.value?.querySelectorAll<HTMLElement>('.chip') ?? [])];
  const index = chipsBefore.findIndex((chip) => chip.dataset.field === field);
  await (field === 'q' ? setQuery('q', '') : setValues(field, []));
  settle(field);
  announce(t('items.filter.removed', { field: fieldName(field) }));
  await nextTick();
  const rest = [...(bar.value?.querySelectorAll<HTMLElement>('.chip') ?? [])];
  const target =
    rest[Math.min(index, rest.length - 1)]?.querySelector<HTMLElement>('button, input');
  (target ?? bar.value?.querySelector<HTMLElement>('.filter-menu button'))?.focus();
}

async function clear() {
  await clearFilters();
  pending.value = new Set();
  emit('cleared');
  await nextTick();
  bar.value?.querySelector<HTMLElement>('.filter-menu button')?.focus();
}

function onTitleBlur() {
  if (search.value === '') settle('q');
}

function onTitleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && search.value === '') {
    event.preventDefault();
    void remove('q');
  }
}

/** `F` opens the Filter menu from anywhere on the page but a text field. */
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'f' && event.key !== 'F') return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  if (isTyping(event.target) || document.querySelector('[role="dialog"][aria-modal="true"]'))
    return;
  event.preventDefault();
  filterMenu.value?.show('first');
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

const actorOf = (option: PickerOption) => actorById.value.get(option.id);
const statusOf = (option: PickerOption) => props.statuses.find((s) => s.id === option.id);
const labelOf = (option: PickerOption) => labels.value.find((l) => l.id === option.id);
</script>

<template>
  <div ref="bar" class="view-bar">
    <div
      v-if="chips.length > 0 || titleChip"
      class="chips"
      role="group"
      :aria-label="t('items.filter.label')"
    >
      <div v-if="titleChip" class="chip" data-field="q">
        <MbIcon :name="FIELD_ICONS.q!" class="chip-icon" />
        <label class="chip-field" :for="`${id}-title`">{{ fieldName('q') }}</label>
        <input
          :id="`${id}-title`"
          ref="titleInput"
          v-model="search"
          class="chip-input"
          type="search"
          autocomplete="off"
          spellcheck="false"
          enterkeyhint="search"
          @blur="onTitleBlur"
          @keydown="onTitleKeydown"
        />
        <MbIconButton
          icon="close"
          size="sm"
          class="chip-remove"
          :label="t('items.filter.remove', { field: fieldName('q') })"
          @click="remove('q')"
        />
      </div>
      <div v-for="field in chips" :key="field" class="chip" :data-field="field">
        <MbPicker
          :ref="(picker) => (pickers[field] = picker as never)"
          class="chip-body"
          variant="quiet"
          multiple
          :label="fieldName(field)"
          :options="options[field]"
          :model-value="values(field)"
          :filter-placeholder="t('items.filter.find')"
          :empty-text="t('items.filter.noMatches')"
          :selected-text="(count: number) => t('items.filter.selected', { count })"
          :clear-label="t('items.filter.clearValues')"
          @update:model-value="onPick(field, $event)"
          @close="onPickerClose(field)"
        >
          <MbIcon :name="FIELD_ICONS[field]!" class="chip-icon" />
          <span class="chip-field" aria-hidden="true">{{ fieldName(field) }}</span>
          {{ ' ' }}
          <span class="chip-value">{{ summary(field) }}</span>
          <template #option="{ option }">
            <StatusGlyph
              v-if="field === 'status' && statusOf(option)"
              :category="statusOf(option)!.category"
            />
            <PriorityMark v-else-if="field === 'priority'" :priority="Number(option.id)" />
            <ActorAvatar
              v-else-if="field === 'assignee' && actorOf(option)"
              :actor="actorOf(option)!"
              size="xs"
            />
            <span v-else-if="field === 'assignee'" class="unassigned" aria-hidden="true"></span>
            <span
              v-else-if="field === 'label' && labelOf(option)"
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${labelOf(option)!.color})` }"
            ></span>
          </template>
        </MbPicker>
        <MbIconButton
          icon="close"
          size="sm"
          class="chip-remove"
          :label="t('items.filter.remove', { field: fieldName(field) })"
          @click="remove(field)"
        />
      </div>
    </div>
    <div class="actions">
      <MbMenuButton
        ref="filterMenu"
        class="filter-menu"
        variant="quiet"
        align="end"
        :items="filterItems"
        shortcut="F"
        @select="addFilter"
      >
        <MbIcon name="filter" />
        <span class="action-label">{{ t('items.filter.add') }}</span>
      </MbMenuButton>
      <MbMenuButton
        v-if="display"
        class="display-menu"
        variant="quiet"
        align="end"
        :items="display"
        @select="emit('display', $event)"
      >
        <MbIcon name="display" />
        <span class="action-label">{{ t('items.display.label') }}</span>
      </MbMenuButton>
    </div>
  </div>
</template>

<style scoped>
.view-bar {
  container-type: inline-size;
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  margin-block-end: var(--mb-space-3);
}

.chips {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1-5);
  min-inline-size: 0;
}

.actions {
  display: flex;
  flex: none;
  gap: var(--mb-space-1);
  margin-inline-start: auto;
}

/* Quiet buttons with an icon and a word: the bar's own actions. */
.actions :deep(.mb-menu-button__trigger--quiet) {
  gap: var(--mb-space-1-5);
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
}

.chip {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  max-inline-size: 100%;
  min-block-size: var(--mb-control-md);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-raised);
  font-size: var(--mb-font-size-sm);
}

.chip[data-field='q'] {
  padding-inline-start: var(--mb-space-2);
  gap: var(--mb-space-1-5);
}

.chip-body {
  min-inline-size: 0;
}

.chip-body :deep(.mb-picker__trigger) {
  gap: var(--mb-space-1-5);
  min-block-size: calc(var(--mb-control-md) - 2px);
  padding-inline: var(--mb-space-2) var(--mb-space-1);
  border-radius: var(--mb-radius-pill);
}

.chip-icon {
  flex: none;
  color: var(--mb-color-text-muted);
}

.chip-field {
  color: var(--mb-color-text-muted);
  white-space: nowrap;
}

.chip-value {
  min-inline-size: 0;
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chip-input {
  inline-size: 7rem;
  max-inline-size: 40vw;
  min-block-size: calc(var(--mb-control-md) - 2px);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mb-color-text);
  font: inherit;
  font-weight: 550;
}

.chip-input:focus {
  outline: none;
}

.chip:focus-within:has(.chip-input:focus-visible) {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.chip-remove {
  flex: none;
  margin-inline-end: 0.125rem;
  border-radius: var(--mb-radius-pill);
}

.unassigned {
  box-sizing: border-box;
  inline-size: 1rem;
  block-size: 1rem;
  border: 1.5px dashed var(--mb-color-text-subtle);
  border-radius: 50%;
}

.swatch {
  inline-size: 0.625rem;
  block-size: 0.625rem;
  border-radius: 50%;
}

/* Below 40rem the actions keep only their icons; the names stay for assistive technology. */
@container (max-width: 40rem) {
  .action-label {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}

@media (forced-colors: active) {
  .chip {
    border-color: CanvasText;
  }
}
</style>
