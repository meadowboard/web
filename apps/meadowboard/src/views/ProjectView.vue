<script setup lang="ts">
import { announce, MbButton, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import {
  compareRank,
  useEngine,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import BlockedNote from './BlockedNote.vue';
import LabelChips from './LabelChips.vue';
import { useOpenBlockers } from './blockers.ts';
import { cycleDates } from './cycles.ts';
import { NO_CYCLE, PRIORITY_OPTIONS, UNASSIGNED, useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import PriorityMark from './PriorityMark.vue';
import ProjectHeader from './ProjectHeader.vue';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ projectKey: string }>();
const captionId = useId();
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
// Without it, items keep their manual order (rank), as on the board.
const SORT_COLUMNS = ['id', 'title', 'assignee', 'status', 'priority'] as const;
type SortColumn = (typeof SORT_COLUMNS)[number];
/** The table's columns in order; all but Labels can be sorted. */
const COLUMNS = ['id', 'title', 'labels', 'assignee', 'status', 'priority'] as const;
const sort = computed(() => {
  const value = queryValue('sort');
  const descending = value.startsWith('-');
  const column = (descending ? value.slice(1) : value) as SortColumn;
  return SORT_COLUMNS.includes(column) ? { column, descending } : undefined;
});

function ariaSort(column: SortColumn) {
  if (sort.value?.column !== column) return undefined;
  return sort.value.descending ? 'descending' : 'ascending';
}

/** Ascending, then descending, then back to the manual order. */
function toggleSort(column: SortColumn) {
  const current = sort.value;
  const next = current?.column !== column ? column : current.descending ? '' : `-${column}`;
  setQuery('sort', next);
  const label = t(`items.column.${column}`);
  announce(
    next === ''
      ? t('items.sort.cleared')
      : t(next.startsWith('-') ? 'items.sort.descending' : 'items.sort.ascending', {
          column: label,
        }),
  );
}

// Urgent (1) first and "no priority" (0) last when ascending.
const priorityOrder = (item: Item) => (item.priority ? item.priority : 5);
const statusPosition = (item: Item) =>
  statusById.value.get(item.status_id)?.position ?? Number.MAX_SAFE_INTEGER;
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
    case 'status':
      return statusPosition(a) - statusPosition(b);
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
const selectedItems = computed(() => filtered.value.filter((i) => selected.value.has(i.id)));
const allSelected = computed(
  () => filtered.value.length > 0 && selectedItems.value.length === filtered.value.length,
);
const someSelected = computed(() => selectedItems.value.length > 0 && !allSelected.value);

function toggle(item: Item, event: Event) {
  const next = new Set(selected.value);
  if ((event.target as HTMLInputElement).checked) next.add(item.id);
  else next.delete(item.id);
  selected.value = next;
}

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

/** Sends one mutation per selected item that `needsChange`, then announces and resets. */
async function applyToSelected(
  needsChange: (item: Item) => boolean,
  mutate: (item: Item, base: { base?: Record<string, unknown> }) => Promise<unknown>,
  message: (count: number) => string,
) {
  const changing = selectedItems.value.filter(needsChange);
  for (const item of changing) {
    const confirmed = engine.getConfirmed('item', item.id);
    await mutate(
      item,
      typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
    );
  }
  announce(message(changing.length));
  await clearSelection();
}

async function applyStatus() {
  const status = statusById.value.get(bulkStatus.value);
  if (!status) return;
  await applyToSelected(
    (item) => item.status_id !== status.id,
    (item, base) => engine.mutate('setStatus', { item_id: item.id, status_id: status.id }, base),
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
    <!-- Focusable so keyboard users can scroll the table sideways on narrow screens. -->
    <div
      v-else-if="filtered.length > 0"
      class="table-scroll"
      role="region"
      tabindex="0"
      :aria-labelledby="captionId"
    >
      <table class="items">
        <caption :id="captionId" class="mb-visually-hidden">
          {{
            filtering
              ? t('items.captionFiltered', { project: project.name, count: filtered.length })
              : t('items.caption', { project: project.name, count: items.length })
          }}
        </caption>
        <thead>
          <tr>
            <template v-for="column in COLUMNS" :key="column">
              <th v-if="column === 'labels'" scope="col">{{ t('items.column.labels') }}</th>
              <th v-else scope="col" :aria-sort="ariaSort(column)">
                <button type="button" class="sort" @click="toggleSort(column as SortColumn)">
                  {{ t(`items.column.${column}`) }}
                  <svg class="sort-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <path
                      v-if="ariaSort(column as SortColumn) !== 'descending'"
                      d="M8 3 12 8H4z"
                      :class="{ active: ariaSort(column as SortColumn) === 'ascending' }"
                    />
                    <path
                      v-if="ariaSort(column as SortColumn) !== 'ascending'"
                      d="M8 13 4 8h8z"
                      :class="{ active: ariaSort(column as SortColumn) === 'descending' }"
                    />
                  </svg>
                </button>
              </th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in filtered" :key="item.id">
            <td class="id">
              <input
                v-if="!archived"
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
                @change="toggle(item, $event)"
              />
              <span v-if="item.number != null" translate="no"
                >{{ project.key }}-{{ item.number }}</span
              >
              <span v-else class="pending">{{ t('items.numberPending') }}</span>
            </td>
            <th scope="row" class="title">
              <RouterLink
                :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                >{{ item.title }}</RouterLink
              >
            </th>
            <td><LabelChips :labels="ofItem(item)" /></td>
            <td>
              <span
                v-if="item.assignee_actor_id && actorById.get(item.assignee_actor_id)"
                class="who"
              >
                <ActorAvatar :actor="actorById.get(item.assignee_actor_id)!" />
                {{ assigneeName(item) }}
              </span>
            </td>
            <td>
              <span class="status">
                <StatusGlyph :category="statusById.get(item.status_id)?.category ?? ''" />
                {{ statusName(i18n, statusById.get(item.status_id)) }}
              </span>
              <BlockedNote :blockers="blockersOf(item)" />
            </td>
            <td>
              <span class="priority">
                <PriorityMark :priority="item.priority ?? 0" />
                {{ t('items.priority', { priority: String(item.priority ?? 0) }) }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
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

.bulk input[type='checkbox'],
.items .select {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.items .select {
  margin-inline-end: var(--mb-space-2);
  vertical-align: middle;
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
.bulk input[type='checkbox']:focus-visible,
.items .select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.empty {
  color: var(--mb-color-text-muted);
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
}

.items {
  inline-size: 100%;
  border-collapse: collapse;
}

.items th,
.items td {
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
  font-size: var(--mb-font-size-sm);
  text-align: start;
  vertical-align: middle;
}

.items tbody tr:last-child > * {
  border-block-end: 0;
}

.items tbody tr:hover > * {
  background-color: var(--mb-color-bg);
}

.items thead th {
  padding-block: var(--mb-space-2);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
  white-space: nowrap;
}

.who,
.status,
.priority {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  white-space: nowrap;
}

.status {
  margin-inline-end: var(--mb-space-2);
}

.who {
  white-space: nowrap;
}

.sort {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-block-size: var(--mb-target-min, 24px);
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.sort:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.sort-icon {
  inline-size: 1em;
  block-size: 1em;
  fill: currentColor;
  opacity: 0.45;
}

.sort-icon .active {
  opacity: 1;
}

[aria-sort] .sort {
  color: var(--mb-color-text);
}

.items .title {
  /* Keep titles readable on narrow screens; the region scrolls sideways instead. */
  min-inline-size: 12rem;
  font-weight: 400;
  overflow-wrap: break-word;
}

.items .title a {
  color: var(--mb-color-text);
  font-weight: 550;
  text-decoration: none;
}

.items .title a:hover {
  text-decoration: underline;
}

.items .id {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  white-space: nowrap;
}

.pending {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-family);
  white-space: normal;
}
</style>
