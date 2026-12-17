<script setup lang="ts">
import { useCommand, useCommandSelection } from '../commands.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { useAccount } from '../connection/account.ts';
import {
  announce,
  MbButton,
  MbIconButton,
  MbPicker,
  type MenuItem,
  type PickerOption,
} from '@meadowboard/ui';
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  useTemplateRef,
  watch,
} from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { useDockedEnd } from '../docked-end.ts';
import { isApple, offerUndo } from '../undo.ts';
import {
  compareRank,
  useEngine,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import EmptyState from './EmptyState.vue';
import { cycleDates, useProjectCycles } from './cycles.ts';
import ItemList from './ItemList.vue';
import type { ItemMove } from './list-moves.ts';
import { useOpenBlockers } from './blockers.ts';
import { PRIORITY_OPTIONS, useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import NewItemButton from './NewItemButton.vue';
import NotFoundView from './NotFoundView.vue';
import { toolbarEntry, useRovingToolbar } from './roving-toolbar.ts';
import PeekPanel from './PeekPanel.vue';
import DueDateDialog from './DueDateDialog.vue';
import RenameItemDialog from './RenameItemDialog.vue';
import { peekWidthCss, usePeek } from './peek.ts';
import ProjectHeader from './ProjectHeader.vue';
import { useProjectReleases } from './releases.ts';
import { statusName } from './status-name.ts';
import type { FieldValue } from '../fields/item-fields.ts';
import { laneName, lanesOf, movedFieldValue } from './lanes.ts';
import {
  asLane,
  groupFromQuery,
  LANES,
  LIST_PROPERTIES,
  listPropertiesFromQuery,
  isFieldProperty,
  showFromProperties,
  useGroupableFields,
  useProjectFields,
  type Lane,
  type ListProperty,
} from './saved-views.ts';
import { useRoute } from 'vue-router';
import ViewBar from './ViewBar.vue';

const props = defineProps<{
  projectKey: string;
  /**
   * The project's Backlog, a built-in view: work not started yet (backlog and to do) that is in
   * no cycle or in an open one, in manual order, in one section per open cycle and a last "No
   * cycle" section when the project uses cycles.
   */
  backlog?: boolean;
}>();
const i18n = useI18n();
const { t } = i18n;

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const statuses = useRecords<Status>('status');

const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
const projectItems = computed(() =>
  allItems.value
    .filter((item) => item.project_id === project.value?.id && !item.archived_at)
    .toSorted(compareRank),
);
const projectCycles = useProjectCycles(() => project.value?.id);
const projectReleases = useProjectReleases(() => project.value?.id);
/** A cycle is open until the end of its last day: today's date, read on the device. */
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
/** In the Backlog of a project that uses cycles: its open cycles, in date order. */
const openCycles = computed(() =>
  props.backlog && projectCycles.value.length > 0
    ? projectCycles.value.filter((cycle) => cycle.ends_on >= today())
    : undefined,
);
const BACKLOG_CATEGORIES = new Set(['backlog', 'todo']);
const items = computed(() => {
  if (!props.backlog) return projectItems.value;
  const open = openCycles.value && new Set(openCycles.value.map((cycle) => cycle.id));
  return projectItems.value.filter(
    (item) =>
      BACKLOG_CATEGORIES.has(statusById.value.get(item.status_id)?.category ?? '') &&
      (!open || !item.cycle_id || open.has(item.cycle_id)),
  );
});
const { ofItem, byProject: labelsByProject } = useItemLabels();
const projectStatuses = computed(() =>
  statuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);

const engine = useEngine();
const bulkId = useId();

// Filters live in the URL, so a filtered list can be bookmarked and shared.
const { queryValue, setQuery, assigneeGroups, actorById, matches, filtering } = useItemFilters(
  project,
  { withStatus: true },
);
const blockersOf = useOpenBlockers();

// Sorting also lives in the URL: `sort=priority` ascending, `sort=-priority` descending.
// Without it, items keep their manual order (rank), as on the board. Sorting applies within
// each status group.
const SORT_COLUMNS = ['id', 'title', 'assignee', 'priority'] as const;
type SortColumn = (typeof SORT_COLUMNS)[number];
const sort = computed(() => {
  // The Backlog is the plan, so it is always in the manual order.
  if (props.backlog) return undefined;
  const value = queryValue('sort');
  const descending = value.startsWith('-');
  const column = (descending ? value.slice(1) : value) as SortColumn;
  return SORT_COLUMNS.includes(column) ? { column, descending } : undefined;
});
const sortValue = computed({
  get: () => (sort.value ? `${sort.value.descending ? '-' : ''}${sort.value.column}` : ''),
  set: (value) => setQuery('sort', value),
});

// Grouping lives in the URL too: `group=assignee` or `group=priority`, by status without it.
// The Backlog is always grouped by cycle.
const route = useRoute();
const groupableFields = useGroupableFields(project);
const projectFields = useProjectFields(project);
const groupBy = computed<Lane | undefined>(() => {
  if (props.backlog) return undefined;
  const lane = groupFromQuery(route.query);
  // A grouping by a field the project's items don't have shows by status.
  return lane?.startsWith('field:') && !groupableFields.value.has(lane) ? undefined : lane;
});
const laneField = computed(() =>
  groupBy.value ? groupableFields.value.get(groupBy.value) : undefined,
);

// What each row shows lives in the URL too (`show`), with a default set without it.
const listProperties = computed(() => listPropertiesFromQuery(route.query));
const PROPERTY_LABELS: Record<ListProperty, string> = {
  priority: 'items.column.priority',
  key: 'items.column.id',
  status: 'item.field.status',
  labels: 'items.column.labels',
  due_on: 'item.field.due',
  estimate: 'item.field.estimate',
  assignee: 'items.column.assignee',
};

/** The Display menu: the grouping, the order, its direction, then what rows show. */
const displayItems = computed<MenuItem[]>(() => {
  const grouping = t('items.groupBy.label');
  const order = t('items.sort.label');
  const direction = t('items.sort.direction');
  return [
    {
      id: 'group:status',
      label: t('items.groupBy.status'),
      group: grouping,
      type: 'radio',
      checked: !groupBy.value,
    },
    ...LANES.map((lane) => ({
      id: `group:${lane}`,
      label: t(`items.groupBy.${lane}`),
      group: grouping,
      type: 'radio' as const,
      checked: groupBy.value === lane,
    })),
    ...[...groupableFields.value].map(([lane, field]) => ({
      id: `group:${lane}`,
      label: t('items.groupBy.field', { field: field.name }),
      group: grouping,
      type: 'radio' as const,
      checked: groupBy.value === lane,
    })),
    {
      id: 'manual',
      label: t('items.sort.manual'),
      group: order,
      type: 'radio',
      checked: !sort.value,
    },
    ...SORT_COLUMNS.map((column) => ({
      id: column,
      label: t(`items.column.${column}`),
      group: order,
      type: 'radio' as const,
      checked: sort.value?.column === column,
    })),
    ...(['ascending', 'descending'] as const).map((way) => ({
      id: way,
      label: t(`items.sort.${way}`),
      group: direction,
      type: 'radio' as const,
      checked: Boolean(sort.value) && sort.value?.descending === (way === 'descending'),
      disabled: !sort.value,
    })),
    ...LIST_PROPERTIES.map((property) => {
      const on = listProperties.value.includes(property);
      return {
        id: `show:${property}`,
        label: t(PROPERTY_LABELS[property]),
        group: t('items.show.label'),
        type: 'checkbox' as const,
        checked: on,
        // The last property shown can't be hidden.
        disabled: on && listProperties.value.length === 1,
      };
    }),
    ...[...projectFields.value].map(([property, field]) => {
      const on = listProperties.value.includes(property);
      return {
        id: `show:${property}`,
        label: field.name,
        group: t('items.show.label'),
        type: 'checkbox' as const,
        checked: on,
        disabled: on && listProperties.value.length === 1,
      };
    }),
  ];
});
function onDisplay(choice: string) {
  if (choice.startsWith('show:')) {
    const property = choice.slice('show:'.length);
    const field = isFieldProperty(property) ? projectFields.value.get(property) : undefined;
    if (!field && !LIST_PROPERTIES.includes(property as ListProperty)) return;
    const on = (listProperties.value as readonly string[]).includes(property);
    if (on && listProperties.value.length === 1) return;
    const next = on
      ? listProperties.value.filter((p) => p !== property)
      : [...listProperties.value, property];
    void setQuery('show', showFromProperties(next));
    const name = field?.name ?? t(PROPERTY_LABELS[property as ListProperty]);
    announce(t(on ? 'items.show.hidden' : 'items.show.shown', { property: name }));
  } else if (choice.startsWith('group:')) {
    const lane = choice.slice('group:'.length);
    void setQuery('group', asLane(lane) ?? '');
  } else if (choice === 'manual') sortValue.value = '';
  else if (choice === 'ascending' || choice === 'descending') {
    if (sort.value) sortValue.value = `${choice === 'descending' ? '-' : ''}${sort.value.column}`;
  } else sortValue.value = `${sort.value?.descending ? '-' : ''}${choice}`;
}

// Urgent (1) first and "no priority" (0) last when ascending.
const priorityOrder = (item: Item) => (item.priority ? item.priority : 5);
const collator = computed(() => new Intl.Collator(i18n.locale.value, { sensitivity: 'base' }));
const assigneeName = (item: Item) =>
  item.assignee_actor_id ? actorById.value.get(item.assignee_actor_id)?.display_name : undefined;

function compareBy(column: SortColumn, a: Item, b: Item): number {
  switch (column) {
    case 'id':
      return (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER);
    case 'title':
      return collator.value.compare(a.title, b.title);
    case 'assignee': {
      // Unassigned items come last when ascending.
      const left = assigneeName(a);
      const right = assigneeName(b);
      if (left === undefined || right === undefined) {
        return (left === undefined ? 1 : 0) - (right === undefined ? 1 : 0);
      }
      return collator.value.compare(left, right);
    }
    case 'priority':
      return priorityOrder(a) - priorityOrder(b);
  }
}

const filtered = computed(() => {
  const matching = items.value.filter((item) => matches(item));
  const order = sort.value;
  if (!order) return matching;
  const direction = order.descending ? -1 : 1;
  // Ties keep the manual order, so the result is stable.
  return matching.toSorted(
    (a, b) => direction * compareBy(order.column, a, b) || compareRank(a, b),
  );
});

// Tell screen reader users how many items match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
/** Set by the Clear filters button, so the next count announcement says so. */
let cleared = false;
watch([() => filtered.value.length, filtering], ([count, active], [oldCount, wasActive]) => {
  if (count === oldCount && active === wasActive) return;
  // Without a filter the count only changes through sync, which is not news.
  if (!active && !wasActive) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    announce(t(cleared ? 'items.filter.cleared' : 'items.filter.result', { count }));
    cleared = false;
  }, 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));
function onCleared() {
  cleared = true;
}

usePageTitle(() => project.value?.name ?? t('notFound.heading'));

// An item can open in the panel beside the list (Space on a row, or Peek in its menu).
const peek = usePeek(() => filtered.value);
/** The ids of the shown items in the list's order, for the panel's pager. */
const listOrder = ref<string[]>([]);
watch(
  [filtered, peek.peekId],
  () => {
    if (!peek.peekId.value) return;
    // Only rows that show: a folded group's rows are not part of the order.
    const rows = [
      ...document.querySelectorAll<HTMLElement>('.item-list li.row[data-item-id]'),
    ].filter((row) => !row.closest('[hidden]'));
    listOrder.value = [...new Set(rows.map((row) => row.dataset.itemId!))];
  },
  { flush: 'post', immediate: true },
);
function onPeek(item: Item) {
  peek.show(item.id);
}
async function onPeekGo(id: string) {
  peek.show(id);
  await nextTick();
  peek.rowLink(id)?.scrollIntoView({ block: 'nearest' });
}

// Bulk changes act on the selected items that are shown, so nothing hidden by a filter
// is changed by accident. The server rejects changes in an archived project, so offer none.
const archived = computed(() => Boolean(project.value?.archived_at));
const selected = ref(new Set<string>());
watch(filtered, (shown) => {
  const visible = new Set(shown.map((item) => item.id));
  const kept = [...selected.value].filter((id) => visible.has(id));
  if (kept.length !== selected.value.size) selected.value = new Set(kept);
});
function toggle(item: Item, checked: boolean) {
  selectGroup([item], checked);
}
function selectGroup(items: Item[], checked: boolean) {
  const next = new Set(selected.value);
  for (const item of items) {
    if (checked) next.add(item.id);
    else next.delete(item.id);
  }
  selected.value = next;
}

const listLabel = computed(() =>
  project.value
    ? props.backlog
      ? t('items.backlogCaption', { project: project.value.name, count: filtered.value.length })
      : filtering.value
        ? t('items.captionFiltered', { project: project.value.name, count: filtered.value.length })
        : t('items.caption', { project: project.value.name, count: items.value.length })
    : '',
);

const referenceOf = (item: Item) =>
  item.number != null && project.value ? `${project.value.key}-${item.number}` : item.title;
const sortedBy = computed(() => (sort.value ? t(`items.column.${sort.value.column}`) : undefined));

/**
 * Moves an item in the manual order with `moveItem`, and into another status group first with
 * `setStatus` when it was dropped there. Announces where it went and offers Undo, which puts it
 * back in its old status after the item that was before it.
 */
async function moveItem(move: ItemMove) {
  if (move.cycleId !== undefined) return moveInBacklog(move);
  if (move.lane !== undefined && groupBy.value) return moveInLane(move, groupBy.value);
  const { item, statusId, after } = move;
  const sameStatus = items.value.filter((other) => other.status_id === item.status_id);
  const index = sameStatus.findIndex((other) => other.id === item.id);
  const before = sameStatus[index - 1]?.id ?? null;
  const oldStatus = item.status_id;
  const changesStatus = statusId !== oldStatus;
  if (changesStatus) {
    const confirmed = engine.getConfirmed('item', item.id);
    await engine.mutate(
      'setStatus',
      { item_id: item.id, status_id: statusId },
      typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
    );
  }
  await engine.mutate('moveItem', { item_id: item.id, after_item_id: after?.id ?? null });
  const group = statusName(i18n, statusById.value.get(statusId));
  announceMove(item, after, group, move, async () => {
    if (changesStatus) await engine.mutate('setStatus', { item_id: item.id, status_id: oldStatus });
    await engine.mutate('moveItem', { item_id: item.id, after_item_id: before });
  });
}

/** The cycle section an item is in on the Backlog: its open cycle, or none. */
function sectionOf(item: Item): string | null {
  return item.cycle_id && openCycles.value?.some((c) => c.id === item.cycle_id)
    ? item.cycle_id
    : null;
}

/**
 * Moves an item on the Backlog: into another cycle section first with `updateItemFields`
 * (`cycle_id`), then to its slot with `moveItem`. Undo puts back both.
 */
async function moveInBacklog({ item, cycleId = null, after }: ItemMove) {
  const section = sectionOf(item);
  const sameSection = items.value.filter((other) => sectionOf(other) === section);
  const index = sameSection.findIndex((other) => other.id === item.id);
  const before = sameSection[index - 1]?.id ?? null;
  const oldCycle = item.cycle_id ?? null;
  const changesCycle = cycleId !== section;
  if (changesCycle) {
    const confirmed = engine.getConfirmed('item', item.id);
    await engine.mutate(
      'updateItemFields',
      { item_id: item.id, fields: { cycle_id: cycleId } },
      typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
    );
  }
  await engine.mutate('moveItem', { item_id: item.id, after_item_id: after?.id ?? null });
  const group = cycleId
    ? (openCycles.value?.find((c) => c.id === cycleId)?.name ?? '')
    : t('items.group.noCycle');
  announceMove(item, after, group, { item, statusId: item.status_id, cycleId, after }, async () => {
    if (changesCycle)
      await engine.mutate('updateItemFields', { item_id: item.id, fields: { cycle_id: oldCycle } });
    await engine.mutate('moveItem', { item_id: item.id, after_item_id: before });
  });
}

/**
 * Moves an item in a list grouped by assignee, priority or a custom field: into another section
 * first with `assign`, `updateItemFields` (`priority`) or `setCustomFieldValue`, then to its slot
 * with `moveItem`. Undo puts back both.
 */
async function moveInLane({ item, lane = '', fromLane, after }: ItemMove, by: Lane) {
  const section = fromLane ?? lanesOf(item, by)[0]!;
  const sameSection = items.value.filter((other) => lanesOf(other, by).includes(section));
  const index = sameSection.findIndex((other) => other.id === item.id);
  const before = sameSection[index - 1]?.id ?? null;
  const changes = lane !== section;
  const field = laneField.value;
  const fieldValue = () =>
    (item.custom_fields as Record<string, Record<string, unknown>> | undefined)?.workspace?.[
      field!.key
    ];
  const oldValue = field ? fieldValue() : undefined;
  const setLane = (value: string, base = {}) =>
    field
      ? engine.mutate(
          'setCustomFieldValue',
          {
            item_id: item.id,
            app: 'workspace',
            key: field.key,
            value: movedFieldValue(field, oldValue, section, value),
          },
          base,
        )
      : by === 'assignee'
        ? engine.mutate('assign', { item_id: item.id, assignee_actor_id: value || null }, base)
        : engine.mutate(
            'updateItemFields',
            { item_id: item.id, fields: { priority: Number(value) || 0 } },
            base,
          );
  const restore = () =>
    field
      ? engine.mutate('setCustomFieldValue', {
          item_id: item.id,
          app: 'workspace',
          key: field.key,
          value: (oldValue ?? null) as FieldValue,
        })
      : setLane(section);
  if (changes) {
    const confirmed = engine.getConfirmed('item', item.id);
    await setLane(
      lane,
      typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
    );
  }
  await engine.mutate('moveItem', { item_id: item.id, after_item_id: after?.id ?? null });
  const again = { item, statusId: item.status_id, lane, fromLane, after };
  announceMove(item, after, laneName(t, by, lane, actorById.value, field), again, async () => {
    if (changes) await restore();
    await engine.mutate('moveItem', { item_id: item.id, after_item_id: before });
  });
}

/** Says where a moved item went and offers Undo; Redo makes the same move again. */
function announceMove(
  item: Item,
  after: Item | null,
  group: string,
  move: ItemMove,
  undo: () => Promise<void>,
) {
  const message = after
    ? t('items.move.after', { item: referenceOf(item), other: referenceOf(after), group })
    : t('items.move.first', { item: referenceOf(item), group });
  offerUndo(t, message, { undo, redo: () => moveItem(move) });
}

const selectedItems = computed(() => filtered.value.filter((i) => selected.value.has(i.id)));
const allSelected = computed(
  () => filtered.value.length > 0 && selectedItems.value.length === filtered.value.length,
);
const someSelected = computed(() => selectedItems.value.length > 0 && !allSelected.value);
const showBulk = computed(() => !archived.value && selectedItems.value.length > 0);

function toggleAll(event: Event) {
  selected.value = (event.target as HTMLInputElement).checked
    ? new Set(filtered.value.map((item) => item.id))
    : new Set();
}

/** The bulk bar's controls, in order: arrow keys move between them. */
const BAR_ITEMS = '.select-all input, .mb-picker__trigger, [data-bulk="clear"]';

// The bulk bar floats at the end of the viewport while something is selected. It comes after
// the list, so it is announced when it appears, and F6 moves focus to it (Shift+F6 back).
const bulkBar = ref<HTMLElement>();
const viewBar = useTemplateRef('viewBar');
useDockedEnd(bulkBar);
useRovingToolbar(bulkBar, BAR_ITEMS);
watch(
  () => showBulk.value,
  (shown) => {
    if (shown) announce(t('items.bulk.shown', { count: selectedItems.value.length }));
  },
);
// Later changes to the selection (X, Shift+arrows, a checkbox) say the new count.
watch(
  () => selectedItems.value.length,
  (count, before) => {
    if (count > 0 && before > 0 && count !== before) announce(t('items.bulk.selected', { count }));
  },
);

/** A row's checkbox, while it is shown (a folded group keeps its rows hidden). */
const shown = (el: HTMLElement | null | undefined) =>
  el && el.getClientRects().length > 0 ? el : undefined;
const rowBox = (id: string | undefined) =>
  id === undefined
    ? undefined
    : shown(
        document.querySelector<HTMLInputElement>(
          `.item-list [data-item-id="${CSS.escape(id)}"] input.select`,
        ),
      );
const firstRowBox = () =>
  [...document.querySelectorAll<HTMLElement>('.item-list input.select')].find((el) => shown(el));
/** The row to come back to from the bar: the focused row, else the first selected one. */
let lastRowId: string | undefined;

async function clearSelection() {
  const back = lastRowId ?? selectedItems.value[0]?.id;
  selected.value = new Set();
  await nextTick();
  // Back to the row the person came from; when a change moved it into a folded group, to the
  // first row instead.
  (rowBox(back) ?? firstRowBox())?.focus();
}

function focusBar() {
  toolbarEntry(bulkBar.value)?.focus();
}

const TEXT_ENTRY =
  'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]';

/** The row checkbox under the event's target, and whether the target is in the bulk bar. */
function placeOf(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  const row = target?.closest<HTMLElement>('.item-list [data-item-id]') ?? undefined;
  if (row) lastRowId = row.dataset.itemId;
  return {
    target,
    row,
    inBar: Boolean(bulkBar.value && target && bulkBar.value.contains(target)),
  };
}

/** The bulk bar's pickers, which S, A, P, L, Shift+C and Shift+M open from the list. */
type BulkField = 'status' | 'assignee' | 'priority' | 'labels' | 'cycle' | 'move';
const bulkPickers: Partial<Record<BulkField, { show: () => void } | null>> = {};
const bulkRef = (field: BulkField) => (picker: unknown) => {
  bulkPickers[field] = picker as { show: () => void } | null;
};
function bulkFieldOf(event: KeyboardEvent): BulkField | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey || !singleKeyShortcuts.value) return undefined;
  if (event.shiftKey) return ({ C: 'cycle', M: 'move' } as const)[event.key as 'C' | 'M'];
  return ({ s: 'status', a: 'assignee', p: 'priority', l: 'labels' } as const)[
    event.key as 's' | 'a' | 'p' | 'l'
  ];
}
const bulkFieldShown = (field: BulkField) =>
  field === 'labels'
    ? projectLabels.value.length > 0
    : field === 'cycle'
      ? projectCycles.value.length > 0
      : field === 'move'
        ? moveOptions.value.length > 0
        : true;

/**
 * Opens a bulk picker for the selection or, with nothing selected, selects the focused row first,
 * so the same key changes one item or many.
 */
async function openBulkPicker(field: BulkField, row: HTMLElement) {
  if (selectedItems.value.length === 0) {
    const id = row.dataset.itemId;
    if (!id) return;
    selected.value = new Set([id]);
    await nextTick();
  }
  bulkPickers[field]?.show();
}

/** The item E renames from its row, while the dialog is open. */
const renaming = ref<Item>();
const renameOpen = computed({
  get: () => renaming.value !== undefined,
  set: (open) => {
    if (!open) renaming.value = undefined;
  },
});

/** The item D sets the due date of, while the dialog is open. */
const dating = ref<Item>();
const dueOpen = computed({
  get: () => dating.value !== undefined,
  set: (open) => {
    if (!open) dating.value = undefined;
  },
});

const account = useAccount();
/** I assigns the selection, or the focused row alone, to the person signed in. */
async function assignToMe(row: HTMLElement) {
  const me = account?.account.actorId;
  if (!me || !actorById.value.has(me)) return;
  if (selectedItems.value.length === 0) {
    const id = row.dataset.itemId;
    if (!id) return;
    selected.value = new Set([id]);
  }
  await applyAssignee(me);
}

/**
 * Backspace archives the selection, or the focused row alone, and offers Undo. Focus moves on to
 * the next row that stays in the list.
 */
async function archiveRows(row: HTMLElement) {
  if (selectedItems.value.length === 0) {
    const id = row.dataset.itemId;
    if (!id) return;
    selected.value = new Set([id]);
  }
  const going = new Set(selectedItems.value.map((item) => item.id));
  const rows = [...document.querySelectorAll<HTMLElement>('.item-list [data-item-id]')].filter(
    (el) => shown(el),
  );
  const at = rows.indexOf(row);
  const next = [...rows.slice(at + 1), ...rows.slice(0, Math.max(at, 0)).reverse()].find(
    (el) => !going.has(el.dataset.itemId ?? ''),
  );
  lastRowId = next?.dataset.itemId;
  await applyToSelected(
    (item) => !item.archived_at,
    (item, base) => engine.mutate('archiveItem', { item_id: item.id }, base),
    ({ id }) =>
      () =>
        engine.mutate('unarchiveItem', { item_id: id }),
    (count) => t('items.bulk.archived', { count }),
  );
}

/** Archives the selection from the bulk bar or the palette, as Backspace on its first row does. */
async function archiveSelected() {
  const first = selectedItems.value[0];
  const row =
    first &&
    document.querySelector<HTMLElement>(`.item-list [data-item-id="${CSS.escape(first.id)}"]`);
  if (row) await archiveRows(row);
}

/** Assigns the selection to the person signed in, from the palette, as I does. */
async function assignSelectedToMe() {
  const me = account?.account.actorId;
  if (me && actorById.value.has(me)) await applyAssignee(me);
}

/**
 * Ctrl/⌘+A in the list selects every item shown; Escape in the list or the bar clears it. S, A,
 * P, L, Shift+C and Shift+M on a row change the selection, or that row alone; I assigns it to
 * the person signed in, and Backspace archives it. E renames the focused row's item and D sets its due date.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || archived.value || filtered.value.length === 0) return;
  const { target, row, inBar } = placeOf(event);
  if (target?.closest(`${TEXT_ENTRY}, dialog, [role="dialog"], [role="menu"]`)) return;
  const field = bulkFieldOf(event);
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  if (field && row && bulkFieldShown(field)) {
    event.preventDefault();
    void openBulkPicker(field, row);
  } else if (
    event.key === 'i' &&
    plain &&
    row &&
    singleKeyShortcuts.value &&
    account?.account.actorId
  ) {
    event.preventDefault();
    void assignToMe(row);
  } else if (event.key === 'Backspace' && plain && row && singleKeyShortcuts.value) {
    event.preventDefault();
    void archiveRows(row);
  } else if ((event.key === 'e' || event.key === 'd') && plain && row && singleKeyShortcuts.value) {
    const item = filtered.value.find((it) => it.id === row.dataset.itemId);
    if (item) {
      event.preventDefault();
      if (event.key === 'e') renaming.value = item;
      else dating.value = item;
    }
  } else if (
    event.key.toLowerCase() === 'a' &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    (row || target === document.body || target?.closest('.item-list'))
  ) {
    event.preventDefault();
    selected.value = new Set(filtered.value.map((item) => item.id));
  } else if (
    event.key === 'Escape' &&
    peek.peekId.value &&
    (row || target?.closest('.item-list')) &&
    !document.querySelector('[popover]:popover-open')
  ) {
    // The panel closes before the selection clears; focus stays on the row.
    event.preventDefault();
    void peek.close();
  } else if (
    event.key === 'Escape' &&
    showBulk.value &&
    (inBar || row) &&
    !document.querySelector('[popover]:popover-open')
  ) {
    event.preventDefault();
    void clearSelection();
  }
}

/**
 * While the bar shows, F6 from a row goes to the bar and Shift+F6 from the bar back to the row.
 * Every other F6 moves between the page's regions as usual. Runs before that handler, so it
 * listens in the capture phase.
 */
function onRegionKey(event: KeyboardEvent) {
  if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (!showBulk.value || document.querySelector('dialog[open]')) return;
  const { row, inBar } = placeOf(event);
  if (row && !event.shiftKey) {
    event.preventDefault();
    focusBar();
  } else if (inBar && event.shiftKey) {
    event.preventDefault();
    (rowBox(lastRowId ?? selectedItems.value[0]?.id) ?? firstRowBox())?.focus();
  }
}
onMounted(() => {
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('keydown', onRegionKey, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('keydown', onRegionKey, true);
});

const NONE = '__none__';
const statusOptions = computed<PickerOption[]>(() =>
  projectStatuses.value.map((s) => ({ id: s.id, label: statusName(i18n, s) })),
);
const priorityOptions = computed<PickerOption[]>(() =>
  PRIORITY_OPTIONS.map((value) => ({ id: value, label: t('items.priority', { priority: value }) })),
);
const assigneeOptions = computed<PickerOption[]>(() => [
  { id: NONE, label: t('item.unassigned') },
  ...assigneeGroups.value.flatMap((group) =>
    group.actors.map((actor) => ({
      id: actor.id,
      label: actor.display_name,
      group: t(`item.assigneeGroup.${group.kind}`),
    })),
  ),
]);
const cycleOptions = computed<PickerOption[]>(() => [
  { id: NONE, label: t('item.noCycle') },
  ...projectCycles.value.map((c) => ({
    id: c.id,
    label: c.name,
    description: cycleDates(i18n, c),
  })),
]);
// Labels toggle: picking one adds it to the selected items that lack it, or, when every one
// already has it, takes it off them all. Each option says how many of them have it now.
const projectLabels = computed(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return labelsByProject(project.value?.id).toSorted((a, b) => collator.compare(a.name, b.name));
});
const labelOptions = computed<PickerOption[]>(() => {
  const total = selectedItems.value.length;
  return projectLabels.value.map((label) => {
    const count = selectedItems.value.filter((i) => i.label_ids?.includes(label.id)).length;
    return {
      id: label.id,
      label: label.name,
      description:
        count === 0
          ? undefined
          : count === total
            ? t('items.bulk.labelOnAll')
            : t('items.bulk.labelOnSome', { count, total }),
    };
  });
});
const labelColor = (option: PickerOption) =>
  projectLabels.value.find((label) => label.id === option.id)?.color;

const hasReleases = computed(
  () => projectReleases.value.unreleased.length + projectReleases.value.released.length > 0,
);
const releaseOptions = computed<PickerOption[]>(() => [
  { id: NONE, label: t('item.noRelease') },
  ...projectReleases.value.unreleased.map((r) => ({
    id: r.id,
    label: r.name,
    group: t('releases.unreleased'),
  })),
  ...projectReleases.value.released.map((r) => ({
    id: r.id,
    label: r.name,
    group: t('releases.released'),
  })),
]);
/** Other open projects the selected items can move to, by name. */
const moveOptions = computed<PickerOption[]>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return projects.value
    .filter((p) => p.id !== project.value?.id && !p.archived_at)
    .toSorted((a, b) => collator.compare(a.name, b.name))
    .map((p) => ({ id: p.id, label: p.name, description: p.key }));
});

const pickerCommon = computed(() => ({
  variant: 'quiet' as const,
  modelValue: null,
  filterPlaceholder: t('item.picker.find'),
  emptyText: t('items.filter.noMatches'),
}));

/**
 * Sends one mutation per selected item that `needsChange`, then confirms with an Undo that puts
 * each changed item back as it was (`restore` is built before the change, from the old item).
 * Redo sends the same mutations again.
 */
async function applyToSelected(
  needsChange: (item: Item) => boolean,
  mutate: (item: Item, base: { base?: Record<string, unknown> }) => Promise<unknown>,
  restore: (item: Item) => () => Promise<unknown>,
  message: (count: number) => string,
) {
  const changing = selectedItems.value.filter(needsChange);
  const undoers = changing.map(restore);
  const apply = async () => {
    for (const item of changing) {
      const confirmed = engine.getConfirmed('item', item.id);
      await mutate(
        item,
        typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
      );
    }
  };
  // Redo applies the same change to the same items again, and offers Undo again.
  const offer = () =>
    offerUndo(t, message(changing.length), {
      undo: async () => {
        for (const undoOne of undoers) await undoOne();
      },
      redo: async () => {
        await apply();
        offer();
      },
    });
  await apply();
  if (changing.length === 0) announce(message(0));
  else offer();
  await clearSelection();
}

async function applyStatus(value: unknown) {
  const status = statusById.value.get(String(value));
  if (!status) return;
  await applyToSelected(
    (item) => item.status_id !== status.id,
    (item, base) => engine.mutate('setStatus', { item_id: item.id, status_id: status.id }, base),
    ({ id, status_id }) =>
      () =>
        engine.mutate('setStatus', { item_id: id, status_id }),
    (count) => t('items.bulk.statusSet', { count, status: statusName(i18n, status) }),
  );
}

async function applyPriority(value: unknown) {
  if (!PRIORITY_OPTIONS.some((option) => option === value)) return;
  const priority = Number(value);
  const label = t('items.priority', { priority: String(value) });
  await applyToSelected(
    (item) => (item.priority ?? 0) !== priority,
    (item, base) =>
      engine.mutate('updateItemFields', { item_id: item.id, fields: { priority } }, base),
    ({ id, priority: before }) =>
      () =>
        engine.mutate('updateItemFields', { item_id: id, fields: { priority: before ?? 0 } }),
    (count) => t('items.bulk.prioritySet', { count, priority: label }),
  );
}

async function applyAssignee(value: unknown) {
  const actor = value === NONE ? undefined : actorById.value.get(String(value));
  if (value !== NONE && !actor) return;
  const id = actor?.id ?? null;
  await applyToSelected(
    (item) => (item.assignee_actor_id ?? null) !== id,
    (item, base) => engine.mutate('assign', { item_id: item.id, assignee_actor_id: id }, base),
    ({ id: itemId, assignee_actor_id: before }) =>
      () =>
        engine.mutate('assign', { item_id: itemId, assignee_actor_id: before ?? null }),
    (count) =>
      actor
        ? t('items.bulk.assigned', { count, name: actor.display_name })
        : t('items.bulk.unassigned', { count }),
  );
}

async function applyMove(value: unknown) {
  const target = projects.value.find((p) => p.id === value);
  if (!target) return;
  await applyToSelected(
    (item) => item.project_id !== target.id,
    (item, base) => engine.mutate('moveItem', { item_id: item.id, project_id: target.id }, base),
    ({ id: itemId, project_id: from }) =>
      () =>
        engine.mutate('moveItem', { item_id: itemId, project_id: from }),
    (count) => t('items.bulk.moved', { count, name: target.name }),
  );
}

async function applyCycle(value: unknown) {
  const cycle = value === NONE ? undefined : projectCycles.value.find((c) => c.id === value);
  if (value !== NONE && !cycle) return;
  const id = cycle?.id ?? null;
  await applyToSelected(
    (item) => (item.cycle_id ?? null) !== id,
    (item, base) =>
      engine.mutate('updateItemFields', { item_id: item.id, fields: { cycle_id: id } }, base),
    ({ id: itemId, cycle_id: before }) =>
      () =>
        engine.mutate('updateItemFields', {
          item_id: itemId,
          fields: { cycle_id: before ?? null },
        }),
    (count) =>
      cycle
        ? t('items.bulk.cycleSet', { count, name: cycle.name })
        : t('items.bulk.cycleCleared', { count }),
  );
}

async function applyLabel(value: unknown) {
  const label = projectLabels.value.find((l) => l.id === value);
  if (!label) return;
  const has = (item: Item) => Boolean(item.label_ids?.includes(label.id));
  const removing = selectedItems.value.every(has);
  // addLabel and removeLabel commute, so they need no base version.
  const change = (remove: boolean) => (itemId: string) =>
    engine.mutate(remove ? 'removeLabel' : 'addLabel', { item_id: itemId, label_id: label.id });
  await applyToSelected(
    (item) => has(item) === removing,
    (item) => change(removing)(item.id),
    ({ id }) =>
      () =>
        change(!removing)(id),
    (count) =>
      t(removing ? 'items.bulk.labelRemoved' : 'items.bulk.labelAdded', {
        count,
        label: label.name,
      }),
  );
}

async function applyRelease(value: unknown) {
  const all = [...projectReleases.value.unreleased, ...projectReleases.value.released];
  const release = value === NONE ? undefined : all.find((r) => r.id === value);
  if (value !== NONE && !release) return;
  const id = release?.id ?? null;
  await applyToSelected(
    (item) => (item.release_id ?? null) !== id,
    (item, base) =>
      engine.mutate('updateItemFields', { item_id: item.id, fields: { release_id: id } }, base),
    ({ id: itemId, release_id: before }) =>
      () =>
        engine.mutate('updateItemFields', {
          item_id: itemId,
          fields: { release_id: before ?? null },
        }),
    (count) =>
      release
        ? t('items.bulk.releaseSet', { count, name: release.name })
        : t('items.bulk.releaseCleared', { count }),
  );
}

// The bulk bar's actions, in the command palette too: it lists them first while items are selected.
useCommandSelection(computed(() => selectedItems.value.length));
const selectionCommand = (
  id: string,
  label: string,
  valueLabel: string,
  values: () => PickerOption[],
  apply: (value: unknown) => Promise<void>,
) =>
  useCommand({
    id: `selection.${id}`,
    label,
    valueLabel,
    onSelection: true,
    values,
    run: (value) => void apply(value),
  });
selectionCommand(
  'status',
  'palette.command.setStatus',
  'items.bulk.status',
  () => statusOptions.value,
  applyStatus,
);
selectionCommand(
  'priority',
  'palette.command.setPriority',
  'items.bulk.priority',
  () => priorityOptions.value,
  applyPriority,
);
selectionCommand(
  'assignee',
  'palette.command.assign',
  'items.bulk.assignee',
  () => assigneeOptions.value,
  applyAssignee,
);
selectionCommand(
  'labels',
  'palette.command.label',
  'items.bulk.labels',
  () => labelOptions.value,
  applyLabel,
);
selectionCommand(
  'cycle',
  'palette.command.setCycle',
  'items.bulk.cycle',
  () => (projectCycles.value.length > 0 ? cycleOptions.value : []),
  applyCycle,
);
selectionCommand(
  'release',
  'palette.command.setRelease',
  'items.bulk.release',
  () => (hasReleases.value ? releaseOptions.value : []),
  applyRelease,
);
selectionCommand(
  'move',
  'palette.command.move',
  'items.bulk.move',
  () => moveOptions.value,
  applyMove,
);
useCommand({
  id: 'selection.assignToMe',
  label: 'palette.command.assignToMe',
  keys: { shown: 'I', aria: 'I', single: true },
  onSelection: true,
  available: () =>
    Boolean(account?.account.actorId && actorById.value.has(account.account.actorId)),
  run: () => void assignSelectedToMe(),
});
useCommand({
  id: 'selection.archive',
  label: 'palette.command.archive',
  icon: 'archive',
  keys: { shown: isApple ? '⌫' : 'Backspace', aria: 'Backspace', single: true },
  onSelection: true,
  available: () => !archived.value,
  run: () => void archiveSelected(),
});
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project">
      <template #tools>
        <ViewBar
          v-if="projectItems.length > 0"
          ref="viewBar"
          :project="project"
          :statuses="projectStatuses"
          with-status
          :display="backlog ? undefined : displayItems"
          @cleared="onCleared"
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
    <EmptyState
      v-if="items.length > 0 && filtered.length === 0 && !openCycles"
      blades="none"
      :heading="t('items.filter.none')"
    >
      <template #actions>
        <MbButton @click="viewBar?.clear()">{{ t('items.filter.clear') }}</MbButton>
      </template>
    </EmptyState>
    <p
      v-else-if="backlog && projectItems.length > 0 && items.length === 0 && !openCycles"
      class="empty"
    >
      {{ t('items.backlogEmpty') }}
    </p>
    <ItemList
      v-else-if="filtered.length > 0 || (openCycles && projectItems.length > 0)"
      :project="project"
      :items="filtered"
      :statuses="projectStatuses"
      :label="listLabel"
      :selected="selected"
      :selectable="!archived"
      :actor-by-id="actorById"
      :labels-of="ofItem"
      :blockers-of="blockersOf"
      :expand-all="filtering"
      :move="archived ? undefined : moveItem"
      :sorted-by="sortedBy"
      :cycles="openCycles"
      :group-by="groupBy"
      :lane-field="laneField"
      :fields="projectFields"
      :properties="listProperties"
      :peekable="peek.room.value"
      :peek-id="peek.peekId.value"
      @peek="onPeek"
      @cursor="(item: Item) => peek.follow(item.id)"
      @toggle="toggle"
      @select-group="selectGroup"
    />
    <div
      v-if="showBulk"
      ref="bulkBar"
      class="bulk"
      role="toolbar"
      :aria-label="t('items.bulk.label')"
    >
      <div class="select-all">
        <input
          :id="`${bulkId}-all`"
          type="checkbox"
          :checked="allSelected"
          :indeterminate="someSelected"
          @change="toggleAll"
        />
        <label :for="`${bulkId}-all`">{{ t('items.bulk.selectAll') }}</label>
      </div>
      <p class="count">{{ t('items.bulk.selected', { count: selectedItems.length }) }}</p>
      <!-- On a phone the actions stay on one line and scroll sideways. -->
      <div class="bulk-actions">
        <MbPicker
          v-bind="pickerCommon"
          :label="t('items.bulk.status')"
          :options="statusOptions"
          :ref="bulkRef('status')"
          data-bulk="status"
          @update:model-value="applyStatus"
        >
          <span aria-hidden="true">{{ t('items.bulk.status') }}</span>
        </MbPicker>
        <MbPicker
          v-bind="pickerCommon"
          :label="t('items.bulk.priority')"
          :options="priorityOptions"
          :ref="bulkRef('priority')"
          data-bulk="priority"
          @update:model-value="applyPriority"
        >
          <span aria-hidden="true">{{ t('items.bulk.priority') }}</span>
        </MbPicker>
        <MbPicker
          v-bind="pickerCommon"
          :label="t('items.bulk.assignee')"
          :options="assigneeOptions"
          :ref="bulkRef('assignee')"
          data-bulk="assignee"
          @update:model-value="applyAssignee"
        >
          <span aria-hidden="true">{{ t('items.bulk.assignee') }}</span>
        </MbPicker>
        <MbPicker
          v-if="projectLabels.length > 0"
          v-bind="pickerCommon"
          :label="t('items.bulk.labels')"
          :options="labelOptions"
          :ref="bulkRef('labels')"
          data-bulk="labels"
          @update:model-value="applyLabel"
        >
          <span aria-hidden="true">{{ t('items.bulk.labels') }}</span>
          <template #option="{ option }">
            <span
              v-if="labelColor(option)"
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${labelColor(option)})` }"
            ></span>
          </template>
        </MbPicker>
        <MbPicker
          v-if="projectCycles.length > 0"
          v-bind="pickerCommon"
          :label="t('items.bulk.cycle')"
          :options="cycleOptions"
          :ref="bulkRef('cycle')"
          data-bulk="cycle"
          @update:model-value="applyCycle"
        >
          <span aria-hidden="true">{{ t('items.bulk.cycle') }}</span>
        </MbPicker>
        <MbPicker
          v-if="hasReleases"
          v-bind="pickerCommon"
          :label="t('items.bulk.release')"
          :options="releaseOptions"
          data-bulk="release"
          @update:model-value="applyRelease"
        >
          <span aria-hidden="true">{{ t('items.bulk.release') }}</span>
        </MbPicker>
        <MbPicker
          v-if="moveOptions.length > 0"
          v-bind="pickerCommon"
          :label="t('items.bulk.move')"
          :options="moveOptions"
          :ref="bulkRef('move')"
          data-bulk="move"
          @update:model-value="applyMove"
        >
          <span aria-hidden="true">{{ t('items.bulk.move') }}</span>
        </MbPicker>
        <MbButton
          variant="quiet"
          size="sm"
          icon="archive"
          data-bulk="archive"
          aria-keyshortcuts="Backspace"
          @click="archiveSelected"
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
        @click="clearSelection"
      />
    </div>
    <PeekPanel
      v-if="peek.peekId.value"
      :project="project"
      :item-id="peek.peekId.value"
      :order="listOrder"
      :style="{ '--mb-peek-width': peekWidthCss() }"
      @go="onPeekGo"
      @close="(refocus: boolean) => peek.close(refocus)"
    />
    <DueDateDialog
      v-if="dating"
      v-model:open="dueOpen"
      :item="dating"
      :reference="referenceOf(dating)"
    />
    <RenameItemDialog
      v-if="renaming"
      v-model:open="renameOpen"
      :item="renaming"
      :reference="referenceOf(renaming)"
    />
  </template>
  <NotFoundView v-else />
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

.empty {
  color: var(--mb-color-text-muted);
}
</style>
