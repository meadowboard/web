<script setup lang="ts">
import {
  announce,
  MbButton,
  MbDialog,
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
import { useRoute, useRouter } from 'vue-router';
import { isApple, isTyping } from '../undo.ts';
import { useEngine } from '../workspace/index.ts';
import type { Project, Status } from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import { cycleDates } from './cycles.ts';
import {
  isFieldFilter,
  NO_CYCLE,
  NOT_SET,
  PRIORITY_OPTIONS,
  UNASSIGNED,
  useItemFilters,
  WAITING_OPTIONS,
  type FilterField,
  type ListField,
} from './item-filters.ts';
import { useFavorites } from './favorites.ts';
import PriorityMark from './PriorityMark.vue';
import SavedViewDialog from './SavedViewDialog.vue';
import {
  filterFromQuery,
  groupingFromQuery,
  orderFromQuery,
  propertiesFromQuery,
  useOpenView,
  viewLocation,
  useFieldTypes,
} from './saved-views.ts';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';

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
  customFields,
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
  waiting: 'clock',
};
const FIELD_TYPE_ICONS: Record<string, MenuItem['icon']> = {
  select: 'label',
  multi_select: 'label',
  actor: 'people',
  checkbox: 'check',
};
const iconOf = (field: FilterField | 'q') =>
  isFieldFilter(field)
    ? (FIELD_TYPE_ICONS[customFields.value.get(field)?.type ?? ''] ?? 'layout-list')
    : FIELD_ICONS[field];
const fieldName = (field: FilterField | 'q') =>
  isFieldFilter(field)
    ? (customFields.value.get(field)?.name ?? field.slice('field:'.length))
    : t(field === 'q' ? 'items.filter.titleField' : `items.filter.field.${field}`);

/** Fields the person just added from the Filter menu and has not given a value yet. */
const pending = ref(new Set<FilterField | 'q'>());

/** The picker's choices for a custom field filter, "not set" last. */
function fieldOptions(field: FilterField): PickerOption[] {
  const definition = isFieldFilter(field) ? customFields.value.get(field) : undefined;
  if (!definition) return [];
  if (definition.type === 'checkbox')
    return [
      { id: 'true', label: t('items.filter.checked') },
      { id: 'false', label: t('items.filter.unchecked') },
    ];
  const none = { id: NOT_SET, label: t('items.filter.notSet', { field: definition.name }) };
  if (definition.type === 'actor')
    return [...options.value.assignee.filter((o) => o.id !== UNASSIGNED), none];
  return [...definition.options.map((o) => ({ id: o.id, label: o.name })), none];
}
const optionsOf = (field: FilterField) =>
  isFieldFilter(field) ? fieldOptions(field) : options.value[field];
const optionOf = (field: FilterField, option: PickerOption) => {
  const definition = isFieldFilter(field) ? customFields.value.get(field) : undefined;
  return definition?.options.find((o) => o.id === option.id);
};
const isActorFilter = (field: FilterField) =>
  field === 'assignee' || (isFieldFilter(field) && customFields.value.get(field)?.type === 'actor');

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
    waiting: WAITING_OPTIONS.map((days) => ({
      id: days,
      label: t('items.filter.waitingLonger', { days: Number(days) }),
    })),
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
    icon: iconOf(field),
    ...(isFieldFilter(field) ? { group: t('items.filter.fieldsGroup') } : {}),
  })),
  ...(filtering.value
    ? [
        {
          id: CLEAR,
          label: t('items.filter.clear'),
          icon: 'close' as const,
          // Only while single keys are on, as with the menu's own F.
          ...(singleKeyShortcuts.value
            ? { keys: [[isApple ? '⇧' : 'Shift', 'F']], ariaKeys: 'Shift+F' }
            : {}),
        },
      ]
    : []),
]);

/** "In progress", "In progress or In review", or "3 statuses". */
function summary(field: FilterField): string {
  const chosen = values(field);
  if (chosen.length === 0) return t('items.filter.any');
  if (chosen.length > 2)
    return isFieldFilter(field)
      ? t('items.filter.count.field', { count: chosen.length })
      : t(`items.filter.count.${field}`, { count: chosen.length });
  // In the picker's order (workflow order for statuses), not the order they were picked.
  const names = optionsOf(field)
    .filter((option) => chosen.includes(option.id))
    .map((option) => option.label);
  return new Intl.ListFormat(formattingLocale(i18n.locale.value), { type: 'disjunction' }).format(
    names,
  );
}

const pickers = ref<Partial<Record<FilterField, { show(): void }>>>({});
const bar = ref<HTMLElement>();
const filterMenu = ref<{ show(at?: 'first' | 'last'): void }>();
const titleInput = ref<HTMLInputElement>();

async function addFilter(field: string) {
  if (field === CLEAR) {
    await clear();
    return;
  }
  const key = field as FilterField | 'q';
  pending.value = new Set(pending.value).add(key);
  await nextTick();
  if (key === 'q') titleInput.value?.focus();
  else pickers.value[key]?.show();
}

function settle(field: FilterField | 'q') {
  if (!pending.value.has(field)) return;
  const next = new Set(pending.value);
  next.delete(field);
  pending.value = next;
}

/** The URL update of the last pick, which a closing picker waits for. */
let picking: Promise<unknown> = Promise.resolve();

/** Keeps the chip while its picker is open, even when its last value is taken off. */
function onPick(field: FilterField, next: string | string[] | null) {
  const list = Array.isArray(next) ? next : next === null ? [] : [next];
  if (list.length === 0) pending.value = new Set(pending.value).add(field);
  picking = setValues(field, list);
}

/**
 * A single choice closes its picker before the URL has its value: the chip stays until it does,
 * so it isn't drawn again and the focus the picker returned to it stays there.
 */
async function onPickerClose(field: FilterField) {
  await picking;
  settle(field);
}

/** Removes a filter, says so, and moves focus to the next chip or the Filter button. */
async function remove(field: FilterField | 'q') {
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

defineExpose({ clear });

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

/**
 * `F` opens the Filter menu from anywhere on the page but a text field; `Shift+F` clears the
 * filters, when there are any.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'f' && event.key !== 'F') return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  if (!singleKeyShortcuts.value) return;
  if (isTyping(event.target) || document.querySelector('[role="dialog"][aria-modal="true"]'))
    return;
  if (event.shiftKey) {
    if (chips.value.length === 0 && !titleChip.value) return;
    event.preventDefault();
    void clear();
    return;
  }
  event.preventDefault();
  filterMenu.value?.show('first');
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

// Saved views: save what the page shows, and change or delete the view that is open.
const route = useRoute();
const fieldTypes = useFieldTypes(() => props.project);
const router = useRouter();
const engine = useEngine();
const { view: openView, representable, modified } = useOpenView(() => props.project);
const { isFavorite, setFavorite } = useFavorites();
const viewDialog = ref(false);
const editingView = ref(false);
const deletingView = ref(false);

const viewItems = computed<MenuItem[]>(() => {
  const view = openView.value;
  if (!view) return [{ id: 'save-new', label: t('savedViews.saveNew'), icon: 'plus' }];
  return [
    {
      id: 'save',
      label: t('savedViews.saveChanges'),
      icon: 'check',
      disabled: !modified.value,
    },
    ...(modified.value
      ? [{ id: 'discard', label: t('savedViews.discard'), icon: 'undo' as const }]
      : []),
    { id: 'save-new', label: t('savedViews.saveNew'), icon: 'plus' },
    isFavorite('view', view.id)
      ? { id: 'unfavorite', label: t('savedViews.unfavorite'), icon: 'star' }
      : { id: 'favorite', label: t('savedViews.favorite'), icon: 'star' },
    { id: 'edit', label: t('savedViews.edit'), icon: 'settings' },
    { id: 'delete', label: t('savedViews.delete'), icon: 'trash' },
  ];
});

async function onView(action: string) {
  const view = openView.value;
  if (action === 'save-new') {
    editingView.value = false;
    viewDialog.value = true;
  } else if (!view) {
    return;
  } else if (action === 'favorite' || action === 'unfavorite') {
    await setFavorite('view', view.id, action === 'favorite', view.name);
  } else if (action === 'edit') {
    editingView.value = true;
    viewDialog.value = true;
  } else if (action === 'delete') {
    deletingView.value = true;
  } else if (action === 'discard') {
    await router.replace(viewLocation(view, props.project));
    announce(t('savedViews.discarded', { name: view.name }));
  } else if (action === 'save') {
    await engine.mutate('updateView', {
      view_id: view.id,
      fields: {
        filter: filterFromQuery(route.query, fieldTypes.value),
        order_by: orderFromQuery(route.query),
        ...(view.layout === 'board' || view.layout === 'list'
          ? groupingFromQuery(view.layout, route.query)
          : {}),
        ...propertiesFromQuery(view.layout, route.query),
      },
    });
    announce(t('savedViews.saved', { name: view.name }));
  }
}

async function deleteView() {
  const view = openView.value;
  deletingView.value = false;
  if (!view) return;
  await engine.mutate('deleteView', { view_id: view.id });
  const query = { ...route.query };
  delete query.view;
  await router.replace({ query });
  announce(t('savedViews.deleted', { name: view.name }));
  await nextTick();
  bar.value?.querySelector<HTMLElement>('.view-menu button')?.focus();
}

const actorOf = (option: PickerOption) => actorById.value.get(option.id);
const statusOf = (option: PickerOption) => props.statuses.find((s) => s.id === option.id);
const labelOf = (option: PickerOption) => labels.value.find((l) => l.id === option.id);
</script>

<template>
  <div ref="bar" class="view-bar">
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
      <MbMenuButton
        class="view-menu"
        variant="quiet"
        align="end"
        :items="viewItems"
        @select="onView"
      >
        <MbIcon name="views" />
        <span class="action-label">{{ t('savedViews.menu') }}</span>
        <span v-if="modified" class="unsaved">{{ t('savedViews.unsaved') }}</span>
      </MbMenuButton>
    </div>
    <div class="filters">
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
            :multiple="field !== 'waiting'"
            :label="fieldName(field)"
            :options="optionsOf(field)"
            :model-value="field === 'waiting' ? (values(field)[0] ?? null) : values(field)"
            :filter-placeholder="t('items.filter.find')"
            :empty-text="t('items.filter.noMatches')"
            :selected-text="(count: number) => t('items.filter.selected', { count })"
            :clear-label="t('items.filter.clearValues')"
            @update:model-value="onPick(field, $event)"
            @close="onPickerClose(field)"
          >
            <MbIcon :name="iconOf(field)!" class="chip-icon" />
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
                v-else-if="isActorFilter(field) && actorOf(option)"
                :actor="actorOf(option)!"
                size="xs"
              />
              <span v-else-if="isActorFilter(field)" class="unassigned" aria-hidden="true"></span>
              <span
                v-else-if="field === 'label' && labelOf(option)"
                class="swatch"
                :style="{ backgroundColor: `var(--mb-label-${labelOf(option)!.color})` }"
              ></span>
              <span
                v-else-if="optionOf(field, option)"
                class="swatch"
                :style="{
                  backgroundColor: `var(--mb-label-${optionOf(field, option)!.color})`,
                }"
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
      <p v-if="openView?.description" class="view-description">{{ openView.description }}</p>
      <p v-if="openView && !representable" class="view-note">{{ t('savedViews.apiFilter') }}</p>
    </div>
    <SavedViewDialog
      v-model:open="viewDialog"
      :project="project"
      :view="editingView ? openView : undefined"
    />
    <MbDialog
      v-model:open="deletingView"
      :title="t('savedViews.deleteTitle', { name: openView?.name ?? '' })"
      :description="t('savedViews.deleteDescription')"
      :close-label="t('savedViews.close')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deletingView = false">{{
          t('savedViews.cancel')
        }}</MbButton>
        <MbButton variant="danger" @click="deleteView">{{
          t('savedViews.deleteConfirm')
        }}</MbButton>
      </template>
    </MbDialog>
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

/* The chips come after the actions in reading order; on a bar of its own they sit before them. */
.filters {
  order: -1;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--mb-space-1-5);
  min-inline-size: 0;
}

.view-description {
  max-inline-size: 48rem;
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
  color: var(--mb-color-text-muted);
}

.view-note {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

/* Changes not saved to the open view: a word, not only a mark. */
.unsaved {
  padding-inline: var(--mb-space-1-5);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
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
/*
 * In a project's header the bar's parts join the row of view tabs: the actions at its end, and
 * the filter chips (when there are any) on a line of their own below it.
 */
.view-row > .view-bar {
  /* A box-less element can't be a size container; the row is the container instead. */
  container-type: normal;
  display: contents;
}

.view-row > .view-bar .filters {
  order: 0;
  flex-basis: 100%;
}

.view-row > .view-bar .filters:empty {
  display: none;
}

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
