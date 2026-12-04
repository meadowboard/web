<script setup lang="ts">
import { announce, MbButton, MbTextField } from '@meadowboard/ui';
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
import ItemList from './ItemList.vue';
import type { ItemMove } from './list-moves.ts';
import { useOpenBlockers } from './blockers.ts';
import { cycleDates } from './cycles.ts';
import { NO_CYCLE, PRIORITY_OPTIONS, UNASSIGNED, useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const statuses = useRecords<Status>('status');

const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const items = computed(() =>
  allItems.value.filter((item) => item.project_id === project.value?.id).toSorted(compareRank),
);
const { ofItem } = useItemLabels();
const projectStatuses = computed(() =>
  statuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);

const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
const engine = useEngine();
const bulkId = useId();

// Filters live in the URL, so a filtered list can be bookmarked and shared.
const {
  queryValue,
  setQuery,
  search,
  cycleFilter,
  cycles,
  labelFilter,
  labels,
  priorityFilter,
  assigneeFilter,
  assigneeGroups,
  actorById,
  matches,
  filtering: filteringShared,
  clearFilters,
} = useItemFilters(project);
const statusFilter = computed({
  get: () => queryValue('status'),
  set: (v) => setQuery('status', v),
});
const filterId = useId();
const blockersOf = useOpenBlockers();

// Sorting also lives in the URL: `sort=priority` ascending, `sort=-priority` descending.
// Without it, items keep their manual order (rank), as on the board. Sorting applies within
// each status group.
const SORT_COLUMNS = ['id', 'title', 'assignee', 'priority'] as const;
type SortColumn = (typeof SORT_COLUMNS)[number];
const sort = computed(() => {
  const value = queryValue('sort');
  const descending = value.startsWith('-');
  const column = (descending ? value.slice(1) : value) as SortColumn;
  return SORT_COLUMNS.includes(column) ? { column, descending } : undefined;
});
const sortValue = computed({
  get: () => (sort.value ? `${sort.value.descending ? '-' : ''}${sort.value.column}` : ''),
  set: (value) => setQuery('sort', value),
});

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
  const matching = items.value.filter(
    (item) => (!statusFilter.value || item.status_id === statusFilter.value) && matches(item),
  );
  const order = sort.value;
  if (!order) return matching;
  const direction = order.descending ? -1 : 1;
  // Ties keep the manual order, so the result is stable.
  return matching.toSorted(
    (a, b) => direction * compareBy(order.column, a, b) || compareRank(a, b),
  );
});
const filtering = computed(() => filteringShared.value || statusFilter.value !== '');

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

const filterForm = ref<HTMLFormElement>();
/** Clears every filter, then moves focus to the search field, since the button disappears. */
async function clear() {
  clearFilters(['status']);
  cleared = true;
  await nextTick();
  filterForm.value?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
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
    ? filtering.value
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
async function moveItem({ item, statusId, after }: ItemMove) {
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
  const message = after
    ? t('items.move.after', { item: referenceOf(item), other: referenceOf(after), group })
    : t('items.move.first', { item: referenceOf(item), group });
  offerUndo(t, message, {
    undo: async () => {
      if (changesStatus)
        await engine.mutate('setStatus', { item_id: item.id, status_id: oldStatus });
      await engine.mutate('moveItem', { item_id: item.id, after_item_id: before });
    },
  });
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
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" />
    <p v-if="items.length === 0" class="empty">{{ t('items.empty') }}</p>
    <form
      v-else
      ref="filterForm"
      role="search"
      class="filters"
      :aria-label="t('items.filter.label')"
      @submit.prevent
    >
      <MbTextField
        v-model="search"
        type="search"
        :label="t('items.filter.search')"
        autocomplete="off"
      />
      <div class="field" :class="{ set: statusFilter }">
        <label :for="`${filterId}-status`">{{ t('items.filter.status') }}</label>
        <select :id="`${filterId}-status`" v-model="statusFilter">
          <option value="">{{ t('items.filter.allStatuses') }}</option>
          <option v-for="status in projectStatuses" :key="status.id" :value="status.id">
            {{ statusName(i18n, status) }}
          </option>
        </select>
      </div>
      <div v-if="cycles.length > 0 || cycleFilter" class="field" :class="{ set: cycleFilter }">
        <label :for="`${filterId}-cycle`">{{ t('items.filter.cycle') }}</label>
        <select :id="`${filterId}-cycle`" v-model="cycleFilter">
          <option value="">{{ t('items.filter.allCycles') }}</option>
          <option :value="NO_CYCLE">{{ t('items.filter.noCycle') }}</option>
          <option v-for="cycle in cycles" :key="cycle.id" :value="cycle.id">
            {{ t('item.cycleOption', { name: cycle.name, dates: cycleDates(i18n, cycle) }) }}
          </option>
        </select>
      </div>
      <div v-if="labels.length > 0 || labelFilter" class="field" :class="{ set: labelFilter }">
        <label :for="`${filterId}-label`">{{ t('items.filter.labelSelect') }}</label>
        <select :id="`${filterId}-label`" v-model="labelFilter">
          <option value="">{{ t('items.filter.allLabels') }}</option>
          <option v-for="label in labels" :key="label.id" :value="label.id">
            {{ label.name }}
          </option>
        </select>
      </div>
      <div class="field" :class="{ set: priorityFilter }">
        <label :for="`${filterId}-priority`">{{ t('items.filter.priority') }}</label>
        <select :id="`${filterId}-priority`" v-model="priorityFilter">
          <option value="">{{ t('items.filter.allPriorities') }}</option>
          <option v-for="value in PRIORITY_OPTIONS" :key="value" :value="value">
            {{ t('items.priority', { priority: value }) }}
          </option>
        </select>
      </div>
      <div
        v-if="assigneeGroups.some((group) => group.actors.length > 0) || assigneeFilter"
        class="field"
        :class="{ set: assigneeFilter }"
      >
        <label :for="`${filterId}-assignee`">{{ t('items.filter.assignee') }}</label>
        <select :id="`${filterId}-assignee`" v-model="assigneeFilter">
          <option value="">{{ t('items.filter.allAssignees') }}</option>
          <option :value="UNASSIGNED">{{ t('item.unassigned') }}</option>
          <template v-for="group in assigneeGroups" :key="group.kind">
            <optgroup v-if="group.actors.length > 0" :label="t(`item.assigneeGroup.${group.kind}`)">
              <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                {{ actor.display_name }}
              </option>
            </optgroup>
          </template>
        </select>
      </div>
      <div class="field" :class="{ set: sortValue }">
        <label :for="`${filterId}-sort`">{{ t('items.sort.label') }}</label>
        <select :id="`${filterId}-sort`" v-model="sortValue">
          <option value="">{{ t('items.sort.manual') }}</option>
          <template v-for="column in SORT_COLUMNS" :key="column">
            <option :value="column">
              {{
                t('items.sort.option', {
                  column: t(`items.column.${column}`),
                  direction: 'ascending',
                })
              }}
            </option>
            <option :value="`-${column}`">
              {{
                t('items.sort.option', {
                  column: t(`items.column.${column}`),
                  direction: 'descending',
                })
              }}
            </option>
          </template>
        </select>
      </div>
      <MbButton v-if="filtering" variant="quiet" size="sm" @click="clear">{{
        t('items.filter.clear')
      }}</MbButton>
    </form>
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
        <MbButton variant="secondary" @click="clearSelection">{{ t('items.bulk.clear') }}</MbButton>
      </template>
    </div>
    <p v-if="items.length > 0 && filtered.length === 0" class="empty">
      {{ t('items.filter.none') }}
    </p>
    <ItemList
      v-else-if="filtered.length > 0"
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

.bulk-action select:focus-visible,
.bulk input[type='checkbox']:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.empty {
  color: var(--mb-color-text-muted);
}
</style>
