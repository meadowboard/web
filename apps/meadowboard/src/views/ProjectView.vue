<script setup lang="ts">
import { announce, MbButton, type MenuItem } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { offerUndo } from '../undo.ts';
import {
  compareRank,
  useEngine,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { cycleDates, useProjectCycles } from './cycles.ts';
import ItemList from './ItemList.vue';
import type { ItemMove } from './list-moves.ts';
import { useOpenBlockers } from './blockers.ts';
import { PRIORITY_OPTIONS, useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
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
  allItems.value.filter((item) => item.project_id === project.value?.id).toSorted(compareRank),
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
const { ofItem } = useItemLabels();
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
  const next = new Set(selected.value);
  if (checked) next.add(item.id);
  else next.delete(item.id);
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
  announceMove(item, after, group, async () => {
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
  announceMove(item, after, group, async () => {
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
  announceMove(item, after, laneName(t, by, lane, actorById.value, field), async () => {
    if (changes) await restore();
    await engine.mutate('moveItem', { item_id: item.id, after_item_id: before });
  });
}

/** Says where a moved item went and offers Undo. */
function announceMove(item: Item, after: Item | null, group: string, undo: () => Promise<void>) {
  const message = after
    ? t('items.move.after', { item: referenceOf(item), other: referenceOf(after), group })
    : t('items.move.first', { item: referenceOf(item), group });
  offerUndo(t, message, { undo });
}

const selectedItems = computed(() => filtered.value.filter((i) => selected.value.has(i.id)));
const allSelected = computed(
  () => filtered.value.length > 0 && selectedItems.value.length === filtered.value.length,
);
const someSelected = computed(() => selectedItems.value.length > 0 && !allSelected.value);

function toggleAll(event: Event) {
  selected.value = (event.target as HTMLInputElement).checked
    ? new Set(filtered.value.map((item) => item.id))
    : new Set();
}

const bulkBar = ref<HTMLElement>();
const bulkStatus = ref('');
watch(
  projectStatuses,
  (list) => {
    if (!list.some((s) => s.id === bulkStatus.value)) bulkStatus.value = list[0]?.id ?? '';
  },
  { immediate: true },
);

async function clearSelection() {
  selected.value = new Set();
  await nextTick();
  bulkBar.value?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
}

/**
 * Sends one mutation per selected item that `needsChange`, then confirms with an Undo that puts
 * each changed item back as it was (`restore` is built before the change, from the old item).
 */
async function applyToSelected(
  needsChange: (item: Item) => boolean,
  mutate: (item: Item, base: { base?: Record<string, unknown> }) => Promise<unknown>,
  restore: (item: Item) => () => Promise<unknown>,
  message: (count: number) => string,
) {
  const changing = selectedItems.value.filter(needsChange);
  const undoers = changing.map(restore);
  for (const item of changing) {
    const confirmed = engine.getConfirmed('item', item.id);
    await mutate(
      item,
      typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
    );
  }
  if (changing.length === 0) announce(message(0));
  else
    offerUndo(t, message(changing.length), {
      undo: async () => {
        for (const undoOne of undoers) await undoOne();
      },
    });
  await clearSelection();
}

async function applyStatus() {
  const status = statusById.value.get(bulkStatus.value);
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

const bulkPriority = ref('0');
async function applyPriority() {
  const priority = Number(bulkPriority.value);
  const label = t('items.priority', { priority: bulkPriority.value });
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

const bulkAssignee = ref('');
async function applyAssignee() {
  const actor = bulkAssignee.value ? actorById.value.get(bulkAssignee.value) : undefined;
  if (bulkAssignee.value && !actor) return;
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

const bulkCycle = ref('');
async function applyCycle() {
  const cycle = bulkCycle.value
    ? projectCycles.value.find((c) => c.id === bulkCycle.value)
    : undefined;
  if (bulkCycle.value && !cycle) return;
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

const hasReleases = computed(
  () => projectReleases.value.unreleased.length + projectReleases.value.released.length > 0,
);
const bulkRelease = ref('');
async function applyRelease() {
  const all = [...projectReleases.value.unreleased, ...projectReleases.value.released];
  const release = bulkRelease.value ? all.find((r) => r.id === bulkRelease.value) : undefined;
  if (bulkRelease.value && !release) return;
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
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" />
    <p v-if="projectItems.length === 0" class="empty">{{ t('items.empty') }}</p>
    <ViewBar
      v-else
      :project="project"
      :statuses="projectStatuses"
      with-status
      :display="backlog ? undefined : displayItems"
      @cleared="onCleared"
      @display="onDisplay"
    />
    <div
      v-if="!archived && filtered.length > 0"
      ref="bulkBar"
      class="bulk"
      role="group"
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
      <p class="count">
        {{
          selectedItems.length > 0
            ? t('items.bulk.selected', { count: selectedItems.length })
            : t('items.bulk.none')
        }}
      </p>
      <template v-if="selectedItems.length > 0">
        <div class="bulk-action">
          <label :for="`${bulkId}-status`">{{ t('items.bulk.status') }}</label>
          <select :id="`${bulkId}-status`" v-model="bulkStatus">
            <option v-for="status in projectStatuses" :key="status.id" :value="status.id">
              {{ statusName(i18n, status) }}
            </option>
          </select>
          <MbButton variant="secondary" @click="applyStatus">{{ t('items.bulk.apply') }}</MbButton>
        </div>
        <div class="bulk-action">
          <label :for="`${bulkId}-priority`">{{ t('items.bulk.priority') }}</label>
          <select :id="`${bulkId}-priority`" v-model="bulkPriority">
            <option v-for="value in PRIORITY_OPTIONS" :key="value" :value="value">
              {{ t('items.priority', { priority: value }) }}
            </option>
          </select>
          <MbButton variant="secondary" @click="applyPriority">{{
            t('items.bulk.applyPriority')
          }}</MbButton>
        </div>
        <div class="bulk-action">
          <label :for="`${bulkId}-assignee`">{{ t('items.bulk.assignee') }}</label>
          <select :id="`${bulkId}-assignee`" v-model="bulkAssignee">
            <option value="">{{ t('item.unassigned') }}</option>
            <template v-for="group in assigneeGroups" :key="group.kind">
              <optgroup
                v-if="group.actors.length > 0"
                :label="t(`item.assigneeGroup.${group.kind}`)"
              >
                <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                  {{ actor.display_name }}
                </option>
              </optgroup>
            </template>
          </select>
          <MbButton variant="secondary" @click="applyAssignee">{{
            t('items.bulk.assign')
          }}</MbButton>
        </div>
        <div v-if="projectCycles.length > 0" class="bulk-action">
          <label :for="`${bulkId}-cycle`">{{ t('items.bulk.cycle') }}</label>
          <select :id="`${bulkId}-cycle`" v-model="bulkCycle">
            <option value="">{{ t('item.noCycle') }}</option>
            <option v-for="cycle in projectCycles" :key="cycle.id" :value="cycle.id">
              {{ t('item.cycleOption', { name: cycle.name, dates: cycleDates(i18n, cycle) }) }}
            </option>
          </select>
          <MbButton variant="secondary" @click="applyCycle">{{
            t('items.bulk.applyCycle')
          }}</MbButton>
        </div>
        <div v-if="hasReleases" class="bulk-action">
          <label :for="`${bulkId}-release`">{{ t('items.bulk.release') }}</label>
          <select :id="`${bulkId}-release`" v-model="bulkRelease">
            <option value="">{{ t('item.noRelease') }}</option>
            <optgroup
              v-if="projectReleases.unreleased.length > 0"
              :label="t('releases.unreleased')"
            >
              <option
                v-for="release in projectReleases.unreleased"
                :key="release.id"
                :value="release.id"
              >
                {{ release.name }}
              </option>
            </optgroup>
            <optgroup v-if="projectReleases.released.length > 0" :label="t('releases.released')">
              <option
                v-for="release in projectReleases.released"
                :key="release.id"
                :value="release.id"
              >
                {{ release.name }}
              </option>
            </optgroup>
          </select>
          <MbButton variant="secondary" @click="applyRelease">{{
            t('items.bulk.applyRelease')
          }}</MbButton>
        </div>
        <MbButton variant="secondary" @click="clearSelection">{{ t('items.bulk.clear') }}</MbButton>
      </template>
    </div>
    <p v-if="items.length > 0 && filtered.length === 0 && !openCycles" class="empty">
      {{ t('items.filter.none') }}
    </p>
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
      @toggle="toggle"
    />
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.bulk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-4);
  margin-block-end: var(--mb-space-3);
}

.select-all,
.bulk-action {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.bulk input[type='checkbox'] {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.bulk .count {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.bulk-action label {
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

/* Long options, such as a cycle with its dates, shrink the select rather than its button. */
.bulk-action {
  min-inline-size: 0;
  max-inline-size: 100%;
}

.bulk-action select {
  min-inline-size: 0;
  max-inline-size: 16rem;
  flex: 0 1 auto;
}

.bulk-action :deep(button) {
  flex: none;
  white-space: nowrap;
}

.bulk-action select:focus-visible,
.bulk input[type='checkbox']:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.empty {
  color: var(--mb-color-text-muted);
}
</style>
