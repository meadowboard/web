<script setup lang="ts">
import { useRejectedItems } from '../sync/rejected-items.ts';
import { useRemoteChanges } from '../sync/remote-changes.ts';
import { usePendingItems } from '../sync/pending-items.ts';
import PendingMark from './PendingMark.vue';
import { announce, MbButton, MbIcon, type MenuItem } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import {
  useRecords,
  type Cycle,
  type Item,
  type Project,
  type Release,
  type Status,
} from '../workspace/index.ts';
import EmptyState from './EmptyState.vue';
import ActorAvatar from './ActorAvatar.vue';
import { useProjectCycles } from './cycles.ts';
import { useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import LabelChips from './LabelChips.vue';
import NewItemButton from './NewItemButton.vue';
import NotFoundView from './NotFoundView.vue';
import PriorityMark from './PriorityMark.vue';
import ProjectHeader from './ProjectHeader.vue';
import { formatDay } from './releases.ts';
import { estimateText } from './estimates.ts';
import {
  hideFromColumns,
  tableFieldColumnsFromQuery,
  useProjectFields,
  tableColumnsFromQuery,
  TABLE_PROPERTIES,
  type FieldProperty,
  type TableProperty,
} from './saved-views.ts';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';
import {
  formatTableSort,
  nextTableSort,
  parseTableSort,
  sortItems,
  SORTABLE_FIELD_TYPES,
  type TableSortColumn,
} from './table-sort.ts';
import ViewBar from './ViewBar.vue';
import DueDateDialog from './DueDateDialog.vue';
import RenameItemDialog from './RenameItemDialog.vue';
import { useItemActions } from './item-actions.ts';
import BulkBar from './BulkBar.vue';
import { useBulkBarKeys, useBulkEdit, type BulkField } from './bulk-edit.ts';
import { isSelectAll, useClickSelection } from './click-select.ts';
import { useAccount } from '../connection/account.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import FieldValue from '../fields/FieldValue.vue';
import { valueInWords, workspaceValue, type FieldValue as Value } from '../fields/item-fields.ts';
import type { Field } from '../connection/config.ts';
import { toCsv } from '../transfer/csv.ts';

/**
 * A project's items as a table: one row per item and one column per property, sortable by
 * clicking a column's heading (WAI-ARIA APG sortable table). Filters and the order live in the
 * URL, like the list's.
 */
const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;
const viewBar = useTemplateRef('viewBar');
const id = useId();
const remoteChanges = useRemoteChanges();
const rejected = useRejectedItems();
const pendingItems = usePendingItems();

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');
const allReleases = useRecords<Release>('release');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const cycles = useProjectCycles(() => project.value?.id);
const { ofItem } = useItemLabels();
const { queryValue, setQuery, actorById, assigneeGroups, matches, filtering } = useItemFilters(
  project,
  {
    withStatus: true,
  },
);

usePageTitle(() =>
  project.value ? t('table.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
const cycleById = computed(() => new Map<string, Cycle>(cycles.value.map((c) => [c.id, c])));
const releaseById = computed(
  () =>
    new Map(
      allReleases.value.filter((r) => r.project_id === project.value?.id).map((r) => [r.id, r]),
    ),
);
const collator = computed(() => new Intl.Collator(i18n.locale.value, { sensitivity: 'base' }));

const sort = computed(() => parseTableSort(queryValue('sort')));

const projectItems = computed(() =>
  allItems.value.filter((item) => item.project_id === project.value?.id && !item.archived_at),
);
const rows = computed(() =>
  sortItems(
    projectItems.value.filter((item) => matches(item)),
    sort.value,
    {
      collator: collator.value,
      statusById: statusById.value,
      cycleById: cycleById.value,
      releaseById: releaseById.value,
      actorName: (actorId) => actorById.value.get(actorId)?.display_name,
    },
  ),
);

/** Every column, with the view property that shows it; the title has none and always shows. */
const COLUMNS: { key: TableSortColumn | 'labels'; label: string; property?: TableProperty }[] = [
  { key: 'id', label: 'items.column.id', property: 'key' },
  { key: 'title', label: 'items.column.title' },
  { key: 'status', label: 'item.field.status', property: 'status' },
  { key: 'priority', label: 'items.column.priority', property: 'priority' },
  { key: 'assignee', label: 'items.column.assignee', property: 'assignee' },
  { key: 'labels', label: 'items.column.labels', property: 'labels' },
  { key: 'cycle', label: 'item.field.cycle', property: 'cycle' },
  { key: 'release', label: 'item.field.release', property: 'release' },
  { key: 'start', label: 'item.field.start', property: 'start_on' },
  { key: 'due', label: 'item.field.due', property: 'due_on' },
  { key: 'estimate', label: 'item.field.estimate', property: 'estimate' },
  { key: 'updated', label: 'table.column.updated', property: 'updated_at' },
  { key: 'changed', label: 'items.column.changed', property: 'status_changed_at' },
];

// The columns shown live in the URL (`hide` lists the hidden ones) and in saved views.
const route = useRoute();
const shownProperties = computed(() => new Set(tableColumnsFromQuery(route.query)));
const shows = (property: TableProperty) => shownProperties.value.has(property);
const columns = computed(() =>
  COLUMNS.filter((column) => !column.property || shows(column.property)),
);
// Custom field columns come after the built-in ones, in the order they were chosen (`show`).
const projectFields = useProjectFields(project);
const shownFieldProperties = computed(() => tableFieldColumnsFromQuery(route.query));
const fieldColumns = computed(() =>
  shownFieldProperties.value.flatMap((property) => {
    const field = projectFields.value.get(property);
    return field ? [field] : [];
  }),
);

/** The Display menu: a checkbox per column. The last one shown can't be hidden. */
const displayItems = computed<MenuItem[]>(() => {
  const group = t('table.columns.label');
  return COLUMNS.filter((column) => column.property)
    .map<MenuItem>((column) => ({
      id: `column:${column.property}`,
      label: t(column.label),
      group,
      type: 'checkbox' as const,
      checked: shows(column.property!),
      // The last built-in column shown can't be hidden; without one, the table shows them all.
      disabled: shows(column.property!) && shownProperties.value.size === 1,
    }))
    .concat(
      [...projectFields.value].map(([property, field]) => {
        const on = shownFieldProperties.value.includes(property);
        return {
          id: `column:${property}`,
          label: field.name,
          group,
          type: 'checkbox' as const,
          checked: on,
          disabled: false,
        };
      }),
    )
    .concat({
      id: 'download:csv',
      label: t('table.download.csv'),
      group: t('table.download.label'),
      disabled: rows.value.length === 0,
    });
});

/** A cell as text for the CSV: dates stay ISO 8601 and nothing is shortened. */
function cellText(item: Item, column: (typeof COLUMNS)[number]['key']): string {
  switch (column) {
    case 'id':
      return item.number != null && project.value ? `${project.value.key}-${item.number}` : '';
    case 'title':
      return item.title;
    case 'status': {
      const status = statusById.value.get(item.status_id);
      return status ? statusName(i18n, status) : '';
    }
    case 'priority':
      return t('items.priority', { priority: String(item.priority ?? 0) });
    case 'assignee':
      return item.assignee_actor_id
        ? (actorById.value.get(item.assignee_actor_id)?.display_name ?? '')
        : '';
    case 'labels':
      return ofItem(item)
        .map((label) => label.name)
        .join(', ');
    case 'cycle':
      return item.cycle_id ? (cycleById.value.get(item.cycle_id)?.name ?? '') : '';
    case 'release':
      return item.release_id ? (releaseById.value.get(item.release_id)?.name ?? '') : '';
    case 'start':
      return item.start_on ?? '';
    case 'due':
      return item.due_on ?? '';
    case 'estimate':
      return item.estimate != null ? estimateText(i18n, scale.value, item.estimate) : '';
    case 'updated':
      return item.updated_at ?? '';
    case 'changed':
      return statusChangedAt(item) ?? '';
    default:
      return '';
  }
}

function fieldText(field: Field, value: Value | undefined): string {
  if (value === undefined || value === null) return '';
  if (field.type === 'text' || field.type === 'url') return String(value);
  return valueInWords(field, value, {
    actor: (actorId) => actorById.value.get(actorId)?.display_name,
    day: (day) => day,
    number: (n) => String(n),
    list: (values) => values.join(', '),
    yes: t('item.customFields.yes'),
    no: t('item.customFields.no'),
    unknown: t('fields.value.unknownOption'),
    someone: t('item.fields.unknownActor'),
  });
}

/** Downloads the rows shown, in their order, with the columns shown. */
function downloadCsv() {
  if (!project.value || rows.value.length === 0) return;
  const header = [
    ...columns.value.map((column) => t(column.label)),
    ...fieldColumns.value.map((field) => field.name),
  ];
  const body = rows.value.map((item) => [
    ...columns.value.map((column) => cellText(item, column.key)),
    ...fieldColumns.value.map((field) => fieldText(field, workspaceValue(item, field.key))),
  ]);
  const url = URL.createObjectURL(
    new Blob([toCsv([header, ...body])], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${project.value.key}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce(t('table.download.done', { count: rows.value.length }));
}
async function onDisplay(choice: string) {
  if (choice === 'download:csv') {
    downloadCsv();
    return;
  }
  const property = choice.replace(/^column:/, '');
  const field = projectFields.value.get(property as FieldProperty);
  if (field) {
    const on = shownFieldProperties.value.includes(property as FieldProperty);
    const next = on
      ? shownFieldProperties.value.filter((p) => p !== property)
      : [...shownFieldProperties.value, property];
    await setQuery('show', next.join(','));
    announce(t(on ? 'table.columns.hidden' : 'table.columns.shown', { column: field.name }));
    return;
  }
  if (!TABLE_PROPERTIES.includes(property as TableProperty)) return;
  const next = new Set(shownProperties.value);
  const showing = !next.has(property as TableProperty);
  if (showing) next.add(property as TableProperty);
  else if (next.size > 1) next.delete(property as TableProperty);
  else return;
  await setQuery('hide', hideFromColumns([...next]));
  const label = t(COLUMNS.find((column) => column.property === property)!.label);
  announce(t(showing ? 'table.columns.shown' : 'table.columns.hidden', { column: label }));
}

function ariaSort(column: string): 'ascending' | 'descending' | undefined {
  if (sort.value?.column !== column) return undefined;
  return sort.value.descending ? 'descending' : 'ascending';
}

async function sortBy(column: TableSortColumn, label: string) {
  const next = nextTableSort(sort.value, column);
  await setQuery('sort', formatTableSort(next));
  announce(
    next
      ? t(next.descending ? 'table.sortedDescending' : 'table.sortedAscending', { column: label })
      : t('table.sortedManually'),
  );
}

const updatedFormat = computed(
  () =>
    new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
      dateStyle: 'medium',
    }),
);
function formatUpdated(at: string | undefined): string {
  const time = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(time) ? '' : updatedFormat.value.format(time);
}
/** When the item entered its status; an item never moved counts from its creation. */
const statusChangedAt = (item: Item) => item.status_changed_at ?? item.created_at;
/** The project's estimate scale, so sizes read as S or M rather than 2 or 3. */
const scale = computed(() => project.value?.estimate_scale);

// Tell screen reader users how many rows match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
let cleared = false;
const shownCount = computed(() => rows.value.length);
watch([shownCount, filtering], ([count, active], [oldCount, wasActive]) => {
  if (count === oldCount && active === wasActive) return;
  if (!active && !wasActive) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    announce(t(cleared ? 'items.filter.cleared' : 'items.filter.result', { count }));
    cleared = false;
  }, 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));

const actions = useItemActions();
const referenceOf = (item: Item) =>
  item.number != null && project.value ? `${project.value.key}-${item.number}` : item.title;
const account = useAccount();
const archived = computed(() => Boolean(project.value?.archived_at));
const rowTitle = (itemId: string) =>
  document.querySelector<HTMLElement>(`tr[data-item-id="${CSS.escape(itemId)}"] th.col-title a`);

/**
 * Rows can be selected (X, or a row's checkbox) and changed together from the bulk bar, as in
 * the list. S, A, P, L, Shift+C and Shift+M open its pickers for the selection, or for the
 * focused row alone; I and Backspace act on the selection too.
 */
const selected = ref(new Set<string>());
const selectedItems = computed(() => rows.value.filter((item) => selected.value.has(item.id)));
const showBulk = computed(() => !archived.value && selectedItems.value.length > 0);
const allSelected = computed(
  () => rows.value.length > 0 && selectedItems.value.length === rows.value.length,
);
const someSelected = computed(() => selectedItems.value.length > 0 && !allSelected.value);
const bulkBar = useTemplateRef('bulkBar');
/** The row to come back to when the selection clears: the one focused last. */
let lastRowId: string | undefined;
const clicks = useClickSelection({ selected, row: 'tbody tr', enabled: () => !archived.value });

function toggle(item: Item, checked: boolean) {
  clicks.setAnchor(item.id);
  const next = new Set(selected.value);
  if (checked) next.add(item.id);
  else next.delete(item.id);
  selected.value = next;
}
function toggleAll(checked: boolean) {
  selected.value = checked ? new Set(rows.value.map((item) => item.id)) : new Set();
}
async function clearSelection() {
  const back = lastRowId ?? selectedItems.value[0]?.id;
  selected.value = new Set();
  await nextTick();
  if (back) rowTitle(back)?.focus();
}
// The bar announces itself when it appears; later changes say the new count.
watch(
  () => selectedItems.value.length,
  (count, before) => {
    if (count > 0 && before === 0) announce(t('items.bulk.shown', { count }));
    else if (count > 0 && count !== before) announce(t('items.bulk.selected', { count }));
  },
);
const bulk = useBulkEdit({
  project,
  statuses,
  selected: selectedItems,
  assigneeGroups,
  actorById,
  done: clearSelection,
});
useBulkBarKeys({
  shown: () => showBulk.value,
  bar: () => bulkBar.value,
  itemOf: (target) => target.closest<HTMLElement>('tbody tr')?.dataset.itemId,
  back: (itemId) => {
    const back = itemId ?? selectedItems.value[0]?.id;
    if (back) rowTitle(back)?.focus();
  },
  clear: () => void clearSelection(),
});

function bulkFieldOf(event: KeyboardEvent): BulkField | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (event.shiftKey) return ({ C: 'cycle', M: 'move' } as const)[event.key as 'C' | 'M'];
  return ({ s: 'status', a: 'assignee', p: 'priority', l: 'labels' } as const)[
    event.key as 's' | 'a' | 'p' | 'l'
  ];
}
/** Opens a bulk picker for the selection, or selects the focused row first. */
async function openBulkPicker(field: BulkField, item: Item) {
  if (selectedItems.value.length === 0) {
    selected.value = new Set([item.id]);
    await nextTick();
  }
  bulkBar.value?.show(field);
}
/** Archives the selection from the bar or with Backspace, with Undo. */
async function archiveSelected() {
  lastRowId = undefined;
  await bulk.archive();
}

const rowTitles = () => [
  ...document.querySelectorAll<HTMLAnchorElement>('.scroller tbody th.col-title a'),
];

/**
 * Keys on a row's title: J and K (or the arrows) move to the next or previous row, Home and End
 * to the first or last. E renames the item, D sets its due date, I assigns it to the person
 * signed in, and Backspace archives it, moving focus to the next row. Ctrl+C copies its
 * reference, with Shift its link. Letters follow the single-key shortcuts setting.
 */
function onRowKey(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  const target = event.target as HTMLElement;
  // Ctrl+A (⌘A) in a row selects every row shown.
  if (!archived.value && target.closest('tbody tr') && isSelectAll(event)) {
    event.preventDefault();
    toggleAll(true);
    return;
  }
  if (!target.matches('th.col-title a')) return;
  const item = rows.value.find((i) => i.id === target.closest<HTMLElement>('tr')?.dataset.itemId);
  if (!item) return;
  if (project.value && actions.copyKey(event, item, project.value.key)) return;
  lastRowId = item.id;
  const letters = singleKeyShortcuts.value;
  if (letters && !archived.value) {
    const field = bulkFieldOf(event);
    if (field && bulk.shows(field)) {
      event.preventDefault();
      void openBulkPicker(field, item);
      return;
    }
  }
  if (event.key === 'Escape' && selected.value.size > 0) {
    if (document.querySelector('[popover]:popover-open, [role="menu"]')) return;
    event.preventDefault();
    void clearSelection();
    return;
  }
  // Shift+Up and Shift+Down extend the selection, as in the list: the row left and the row
  // reached are both selected.
  const extend =
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    (event.key === 'ArrowUp' || event.key === 'ArrowDown');
  if (extend && !archived.value) {
    const titles = rowTitles();
    const next =
      titles[titles.indexOf(target as HTMLAnchorElement) + (event.key === 'ArrowUp' ? -1 : 1)];
    event.preventDefault();
    if (!next) return;
    next.focus();
    const nextId = next.closest<HTMLElement>('tr')?.dataset.itemId;
    const added = new Set(selected.value).add(item.id);
    if (nextId) {
      added.add(nextId);
      clicks.setAnchor(nextId);
    }
    selected.value = added;
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const titles = rowTitles();
  const at = titles.indexOf(target as HTMLAnchorElement);
  let next: HTMLElement | undefined;
  if ((letters && event.key === 'j') || event.key === 'ArrowDown') next = titles[at + 1];
  else if ((letters && event.key === 'k') || event.key === 'ArrowUp') next = titles[at - 1];
  else if (event.key === 'Home') next = titles[0];
  else if (event.key === 'End') next = titles.at(-1);
  else if (letters && !archived.value) {
    // X selects the row or clears it, as its checkbox does.
    if (event.key === 'x') toggle(item, !selected.value.has(item.id));
    else if (selected.value.size > 0 && event.key === 'Backspace') void archiveSelected();
    else if (selected.value.size > 0 && event.key === 'i') {
      const me = actions.canAssignToMe.value ? account?.account.actorId : undefined;
      if (me) void bulk.apply.assignee(me);
    } else if (event.key === 'e') actions.rename.item.value = item;
    else if (event.key === 'd') actions.due.item.value = item;
    else if (event.key === 'i' && actions.canAssignToMe.value) void actions.assignToMe(item);
    else if (event.key === 'Backspace') {
      const nextId = (titles[at + 1] ?? titles[at - 1])?.closest<HTMLElement>('tr')?.dataset.itemId;
      void actions.archive(item).then(async () => {
        await nextTick();
        if (nextId)
          document
            .querySelector<HTMLElement>(`tr[data-item-id="${CSS.escape(nextId)}"] th.col-title a`)
            ?.focus();
      });
    } else return;
    event.preventDefault();
    return;
  } else return;
  event.preventDefault();
  next?.focus();
}
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project">
      <template #tools>
        <ViewBar
          v-if="projectItems.length > 0"
          :project="project"
          :statuses="statuses"
          ref="viewBar"
          with-status
          :display="displayItems"
          @cleared="cleared = true"
          @display="onDisplay"
        />
      </template>
    </ProjectHeader>
    <EmptyState v-if="projectItems.length === 0" blades="one" :heading="t('items.emptyHeading')">
      {{ t('items.emptyBody') }}
      <template #actions>
        <NewItemButton :project="project">
          <template #trigger="{ start }">
            <MbButton variant="secondary" icon="plus" @click="start">{{
              t('newItem.button')
            }}</MbButton>
          </template>
        </NewItemButton>
      </template>
    </EmptyState>
    <template v-else>
      <EmptyState v-if="rows.length === 0" blades="none" :heading="t('items.filter.none')">
        <template #actions>
          <MbButton @click="viewBar?.clear()">{{ t('items.filter.clear') }}</MbButton>
        </template>
      </EmptyState>
      <!-- A wide table scrolls inside its own region, which keyboard users can focus to scroll. -->
      <div v-else class="scroller" role="region" :aria-labelledby="`${id}-caption`" tabindex="0">
        <table data-click-select>
          <caption :id="`${id}-caption`" class="mb-visually-hidden">
            {{ t('table.caption', { project: project.name, count: rows.length }) }}
          </caption>
          <thead>
            <tr>
              <th v-if="!archived" scope="col" class="col-select">
                <span class="mb-visually-hidden">{{ t('table.column.select') }}</span>
              </th>
              <th
                v-for="column in columns"
                :key="column.key"
                scope="col"
                :class="`col-${column.key}`"
                :aria-sort="ariaSort(column.key)"
              >
                <span v-if="column.key === 'labels'">{{ t(column.label) }}</span>
                <button
                  v-else
                  type="button"
                  class="sort"
                  @click="sortBy(column.key, t(column.label))"
                >
                  {{ t(column.label) }}
                  <MbIcon
                    v-if="ariaSort(column.key)"
                    :name="ariaSort(column.key) === 'descending' ? 'arrow-down' : 'arrow-up'"
                  />
                </button>
              </th>
              <th
                v-for="field in fieldColumns"
                :key="field.id"
                scope="col"
                class="col-field"
                translate="no"
                :aria-sort="ariaSort(`field:${field.key}`)"
              >
                <button
                  v-if="SORTABLE_FIELD_TYPES.has(field.type)"
                  type="button"
                  class="sort"
                  @click="sortBy(`field:${field.key}`, field.name)"
                >
                  {{ field.name }}
                  <MbIcon
                    v-if="ariaSort(`field:${field.key}`)"
                    :name="
                      ariaSort(`field:${field.key}`) === 'descending' ? 'arrow-down' : 'arrow-up'
                    "
                  />
                </button>
                <template v-else>{{ field.name }}</template>
              </th>
            </tr>
          </thead>
          <tbody @keydown="onRowKey">
            <tr
              v-for="item in rows"
              :key="item.id"
              :data-item-id="item.id"
              :data-remote-change="remoteChanges.get(item.id)"
              :data-rejected="rejected.has(item.id) ? '' : undefined"
              :class="{ selected: selected.has(item.id) }"
            >
              <td v-if="!archived" class="col-select">
                <input
                  type="checkbox"
                  class="select"
                  :checked="selected.has(item.id)"
                  :aria-label="
                    t('items.bulk.selectItem', {
                      id:
                        item.number != null
                          ? `${project.key}-${item.number}`
                          : t('items.numberPending'),
                      title: item.title,
                    })
                  "
                  @change="toggle(item, ($event.target as HTMLInputElement).checked)"
                />
              </td>
              <td v-if="shows('key')" class="col-id">
                <span v-if="item.number != null" translate="no"
                  >{{ project.key }}-{{ item.number }}</span
                >
                <span v-else class="muted">{{ t('items.numberPending') }}</span>
              </td>
              <th scope="row" class="col-title">
                <RouterLink
                  :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                  :aria-describedby="
                    pendingItems.has(item.id) ? `${id}-pending-${item.id}` : undefined
                  "
                  >{{ item.title }}</RouterLink
                >
                <PendingMark v-if="pendingItems.has(item.id)" :id="`${id}-pending-${item.id}`" />
              </th>
              <td v-if="shows('status')" class="col-status">
                <span v-if="statusById.get(item.status_id)" class="with-glyph">
                  <StatusGlyph :category="statusById.get(item.status_id)!.category" />
                  {{ statusName(i18n, statusById.get(item.status_id)!) }}
                </span>
              </td>
              <td v-if="shows('priority')" class="col-priority">
                <span class="with-glyph">
                  <PriorityMark :priority="item.priority ?? 0" />
                  {{ t('items.priority', { priority: String(item.priority ?? 0) }) }}
                </span>
              </td>
              <td v-if="shows('assignee')" class="col-assignee">
                <span
                  v-if="item.assignee_actor_id && actorById.get(item.assignee_actor_id)"
                  class="with-glyph"
                >
                  <ActorAvatar :actor="actorById.get(item.assignee_actor_id)!" />
                  {{ actorById.get(item.assignee_actor_id)!.display_name }}
                </span>
              </td>
              <td v-if="shows('labels')" class="col-labels">
                <LabelChips :labels="ofItem(item)" />
              </td>
              <td v-if="shows('cycle')" class="col-cycle">
                {{ item.cycle_id ? cycleById.get(item.cycle_id)?.name : '' }}
              </td>
              <td v-if="shows('release')" class="col-release">
                {{ item.release_id ? releaseById.get(item.release_id)?.name : '' }}
              </td>
              <td v-if="shows('start_on')" class="col-start">
                <time v-if="item.start_on" :datetime="item.start_on">{{
                  formatDay(i18n, item.start_on)
                }}</time>
              </td>
              <td v-if="shows('due_on')" class="col-due">
                <time v-if="item.due_on" :datetime="item.due_on">{{
                  formatDay(i18n, item.due_on)
                }}</time>
              </td>
              <td v-if="shows('estimate')" class="col-estimate">
                {{ item.estimate != null ? estimateText(i18n, scale, item.estimate) : '' }}
              </td>
              <td v-if="shows('updated_at')" class="col-updated">
                <time v-if="item.updated_at" :datetime="item.updated_at">{{
                  formatUpdated(item.updated_at)
                }}</time>
              </td>
              <td v-if="shows('status_changed_at')" class="col-changed">
                <time v-if="statusChangedAt(item)" :datetime="statusChangedAt(item)">{{
                  formatUpdated(statusChangedAt(item))
                }}</time>
              </td>
              <td v-for="field in fieldColumns" :key="field.id" class="col-field">
                <FieldValue
                  :field="field"
                  :value="workspaceValue(item, field.key)"
                  :actor-by-id="actorById"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <BulkBar
      v-if="showBulk"
      ref="bulkBar"
      :bulk="bulk"
      :count="selectedItems.length"
      :all-selected="allSelected"
      :some-selected="someSelected"
      @toggle-all="toggleAll"
      @archive="archiveSelected"
      @clear="clearSelection"
    />
    <RenameItemDialog
      v-if="actions.rename.item.value"
      v-model:open="actions.rename.open.value"
      :item="actions.rename.item.value"
      :reference="referenceOf(actions.rename.item.value)"
    />
    <DueDateDialog
      v-if="actions.due.item.value"
      v-model:open="actions.due.open.value"
      :item="actions.due.item.value"
      :reference="referenceOf(actions.due.item.value)"
    />
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.empty,
.muted {
  color: var(--mb-color-text-muted);
}

.scroller {
  overflow-x: auto;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
}

.scroller:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

table {
  inline-size: 100%;
  border-collapse: collapse;
  font-size: var(--mb-font-size-sm);
}

th,
td {
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
  text-align: start;
  vertical-align: middle;
  white-space: nowrap;
}

tbody tr:last-child > * {
  border-block-end: 0;
}

thead th {
  position: sticky;
  inset-block-start: 0;
  padding: 0;
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

thead th > span {
  display: block;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
}

.sort {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  inline-size: 100%;
  min-block-size: var(--mb-control-sm, 2rem);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  user-select: none;
}

@media (hover: hover) {
  .sort:hover {
    color: var(--mb-color-text);
  }
}

.sort:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

[aria-sort] .sort {
  color: var(--mb-color-text);
}

tbody th {
  font-weight: 500;
}

.col-title {
  min-inline-size: 16rem;
  white-space: normal;
}

.col-title a {
  color: var(--mb-color-text);
  text-decoration: none;
}

@media (hover: hover) {
  .col-title a:hover {
    text-decoration: underline;
  }
}

.col-title a:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.col-select {
  inline-size: 1rem;
  padding-inline-end: 0;
}

.select {
  display: block;
  inline-size: 1rem;
  block-size: 1rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

/* A 24px target around the 16px box (WCAG 2.5.8). */
.col-select {
  position: relative;
}

.select::before {
  content: '';
  position: absolute;
  inset: -0.25rem;
}

.select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

tr.selected > * {
  background-color: var(--mb-color-selected);
}

@media (forced-colors: active) {
  tr.selected > * {
    border-block-end: 2px solid Highlight;
  }
}

.col-id {
  color: var(--mb-color-text-muted);
  font-variant-numeric: tabular-nums;
}

.col-estimate {
  text-align: end;
  font-variant-numeric: tabular-nums;
}

@media (hover: hover) {
  tbody tr:hover > * {
    background-color: var(--mb-color-hover, var(--mb-color-surface));
  }
}

.col-labels :deep(.labels) {
  flex-wrap: nowrap;
}

.with-glyph {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
}

@media (forced-colors: active) {
  .scroller {
    border-color: CanvasText;
  }
}
</style>
