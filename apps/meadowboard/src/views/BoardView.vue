<script setup lang="ts">
import { announce, MbButton, MbMenuButton, MbTextField } from '@meadowboard/ui';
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
import StatusGlyph from './StatusGlyph.vue';
import ProjectHeader from './ProjectHeader.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');

const { ofItem } = useItemLabels();
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const archived = computed(() => Boolean(project.value?.archived_at));
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const {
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
  filtering,
  clearFilters,
} = useItemFilters(project);
const filterId = useId();
const projectItems = computed(() =>
  allItems.value.filter((item) => item.project_id === project.value?.id),
);
// Cards hidden by a filter are left out, so moving up or down is relative to what is shown.
const columns = computed(() =>
  statuses.value.map((status) => ({
    status,
    name: statusName(i18n, status),
    items: projectItems.value
      .filter((item) => item.status_id === status.id && matches(item))
      .toSorted(compareRank),
  })),
);
const shownCount = computed(() => columns.value.reduce((sum, c) => sum + c.items.length, 0));

// Tell screen reader users how many cards match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
/** Set by the Clear filters button, so the next count announcement says so. */
let cleared = false;
watch([shownCount, filtering], ([count, active], [oldCount, wasActive]) => {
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
  clearFilters();
  cleared = true;
  await nextTick();
  filterForm.value?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
}

usePageTitle(() =>
  project.value ? t('board.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const board = ref<HTMLElement>();

const UP = 'order:up';
const DOWN = 'order:down';

/** The item's column, in board order. */
function columnOf(item: Item): Item[] {
  return columns.value.find((c) => c.status.id === item.status_id)?.items ?? [];
}

function moveTargets(item: Item) {
  const column = columnOf(item);
  const index = column.findIndex((i) => i.id === item.id);
  return [
    ...(index > 0 ? [{ id: UP, label: t('board.move.up') }] : []),
    ...(index >= 0 && index < column.length - 1 ? [{ id: DOWN, label: t('board.move.down') }] : []),
    ...statuses.value
      .filter((s) => s.id !== item.status_id)
      .map((s) => ({ id: s.id, label: t('board.move.to', { status: statusName(i18n, s) }) })),
  ];
}

/** Moves a card one place up or down in its column, using moveItem's after_item_id. */
async function reorder(item: Item, direction: typeof UP | typeof DOWN) {
  const column = columnOf(item);
  const index = column.findIndex((i) => i.id === item.id);
  // Up: after the card two places above (or first). Down: after the next card.
  const anchor = direction === UP ? (column[index - 2]?.id ?? null) : column[index + 1]?.id;
  if (anchor === undefined) return;
  await engine.mutate('moveItem', { item_id: item.id, after_item_id: anchor });
  await nextTick();
  const position = columnOf(item).findIndex((i) => i.id === item.id) + 1;
  announce(t('board.reordered', { title: item.title, position, count: column.length }));
  focusMoveButton(item);
}

function focusMoveButton(item: Item) {
  board.value
    ?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(item.id)}"] [aria-haspopup="menu"]`)
    ?.focus();
}

async function move(item: Item, statusId: string) {
  if (statusId === UP || statusId === DOWN) {
    await reorder(item, statusId);
    return;
  }
  const status = statuses.value.find((s) => s.id === statusId);
  if (!status) return;
  const confirmed = engine.getConfirmed('item', item.id);
  await engine.mutate(
    'setStatus',
    { item_id: item.id, status_id: statusId },
    typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
  );
  announce(t('board.moved', { title: item.title, status: statusName(i18n, status) }));
  // The card is now in another column; keep focus on its move button there.
  await nextTick();
  focusMoveButton(item);
}

const blockersOf = useOpenBlockers();
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" />
    <p v-if="columns.length === 0" class="empty">{{ t('board.empty') }}</p>
    <form
      v-if="columns.length > 0 && projectItems.length > 0"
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
      <MbButton v-if="filtering" variant="quiet" compact @click="clear">{{
        t('items.filter.clear')
      }}</MbButton>
    </form>
    <div v-if="columns.length > 0" ref="board" class="board">
      <section
        v-for="column in columns"
        :key="column.status.id"
        class="column"
        :aria-labelledby="`column-${column.status.id}`"
      >
        <h2 :id="`column-${column.status.id}`" class="column-heading">
          <StatusGlyph :category="column.status.category" />{{ column.name }}
          <span class="count">{{ t('board.column.count', { count: column.items.length }) }}</span>
        </h2>
        <p v-if="column.items.length === 0" class="empty">{{ t('board.column.empty') }}</p>
        <ul v-else class="cards">
          <li v-for="item in column.items" :key="item.id" class="card" :data-item-id="item.id">
            <div class="card-top">
              <h3 class="card-title">
                <RouterLink
                  :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                  >{{ item.title }}</RouterLink
                >
              </h3>
              <MbMenuButton
                v-if="!archived"
                class="card-menu"
                variant="quiet"
                align="end"
                :items="moveTargets(item)"
                @select="move(item, $event)"
              >
                <svg
                  aria-hidden="true"
                  focusable="false"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                >
                  <circle cx="5" cy="12" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="19" cy="12" r="1.8" />
                </svg>
                <span class="mb-visually-hidden">{{
                  t('board.move.label', { title: item.title })
                }}</span>
              </MbMenuButton>
            </div>
            <BlockedNote :blockers="blockersOf(item)" />
            <LabelChips :labels="ofItem(item)" />
            <p class="card-meta">
              <span v-if="item.number != null" class="id" translate="no">
                {{ project.key }}-{{ item.number }}
              </span>
              <span v-else>{{ t('items.numberPending') }}</span>
              <span class="priority">
                <PriorityMark :priority="item.priority ?? 0" />
                {{ t('items.priority', { priority: String(item.priority ?? 0) }) }}
              </span>
              <span
                v-if="item.assignee_actor_id && actorById.get(item.assignee_actor_id)"
                class="assignee"
              >
                <ActorAvatar :actor="actorById.get(item.assignee_actor_id)!" />
                <span class="mb-visually-hidden">{{
                  t('board.card.assignee', {
                    name: actorById.get(item.assignee_actor_id)!.display_name,
                  })
                }}</span>
              </span>
            </p>
          </li>
        </ul>
      </section>
    </div>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.board {
  /* Columns wrap instead of scrolling sideways, so nothing clips the move menus. */
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(13rem, 100%), 1fr));
  align-items: start;
  gap: var(--mb-space-3);
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
  padding: var(--mb-space-3);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-surface);
}

.column-heading {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  padding-block: var(--mb-space-1) var(--mb-space-2);
  padding-inline: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  font-weight: 650;
}

.count {
  margin-inline-start: auto;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  white-space: nowrap;
}

.cards {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--mb-space-2);
  padding-block: var(--mb-space-3);
  padding-inline: var(--mb-space-4) var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  transition: border-color var(--mb-duration-fast);
}

.card:hover,
.card:focus-within {
  border-color: var(--mb-color-border);
}

.card-top {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-1);
}

.card-title {
  flex: 1;
  margin: 0;
  padding-block-start: var(--mb-space-1);
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.card-title a {
  color: var(--mb-color-text);
  text-decoration: none;
}

.card-title a:hover {
  text-decoration: underline;
}

.card-menu {
  flex: none;
  margin-block-start: calc(-1 * var(--mb-space-1));
}

.card :deep(.labels),
.card :deep(.blocked) {
  margin-inline-end: var(--mb-space-2);
}

.card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: 0;
  margin-inline-end: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.priority {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.assignee {
  display: inline-flex;
  margin-inline-start: auto;
}

.id {
  font-family: var(--mb-font-mono);
  font-weight: 500;
}

.empty {
  margin: 0;
  padding: var(--mb-space-3);
  border: 1px dashed var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  text-align: center;
}

@media (forced-colors: active) {
  .card,
  .column {
    border: 1px solid CanvasText;
  }
}
</style>
