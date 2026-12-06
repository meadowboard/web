<script setup lang="ts">
import { announce, MbIcon, MbMenuButton, type MenuItem } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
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
import { useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';
import ProjectHeader from './ProjectHeader.vue';
import { LANES, lanesFromQuery, type Lane } from './saved-views.ts';
import { statusName } from './status-name.ts';
import ViewBar from './ViewBar.vue';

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
const { matches, filtering, actorById, setQuery } = useItemFilters(project);
const projectItems = computed(() =>
  allItems.value.filter((item) => item.project_id === project.value?.id),
);
const route = useRoute();
/** Swimlanes split the board into rows, by assignee or priority (a view's `sub_group_by`). */
const lanesBy = computed(() => lanesFromQuery(route.query));

function columnsOf(items: Item[]) {
  return statuses.value.map((status) => ({
    status,
    name: statusName(i18n, status),
    items: items.filter((item) => item.status_id === status.id).toSorted(compareRank),
  }));
}

// Cards hidden by a filter are left out, so moving up or down is relative to what is shown.
const shown = computed(() => projectItems.value.filter((item) => matches(item)));
const columns = computed(() => columnsOf(shown.value));
const shownCount = computed(() => shown.value.length);

const NO_LANE = '';
/** The lane of an item: its assignee or priority, or none. */
function laneOf(item: Item, by: Lane): string {
  if (by === 'assignee') return item.assignee_actor_id ?? NO_LANE;
  return item.priority ? String(item.priority) : NO_LANE;
}

const collator = computed(() => new Intl.Collator(i18n.locale.value, { sensitivity: 'base' }));
/**
 * The swimlanes that hold a shown card: people by name, or priorities from Urgent to Low, then
 * the lane for cards without one. Each lane has its own status columns.
 */
const lanes = computed(() => {
  const by = lanesBy.value;
  if (!by) return [];
  const keys = [...new Set(shown.value.map((item) => laneOf(item, by)))];
  const name = (key: string) =>
    by === 'assignee'
      ? key === NO_LANE
        ? t('board.lanes.unassigned')
        : (actorById.value.get(key)?.display_name ?? t('board.lanes.unknownAssignee'))
      : key === NO_LANE
        ? t('board.lanes.noPriority')
        : t('items.priority', { priority: key });
  const sorted = keys
    .filter((key) => key !== NO_LANE)
    .toSorted((a, b) =>
      by === 'assignee' ? collator.value.compare(name(a), name(b)) : Number(a) - Number(b),
    );
  if (keys.includes(NO_LANE)) sorted.push(NO_LANE);
  return sorted.map((key) => {
    const items = shown.value.filter((item) => laneOf(item, by) === key);
    return { key, name: name(key), count: items.length, columns: columnsOf(items) };
  });
});

/** What the board shows: one row per swimlane, or a single row of columns without them. */
const groups = computed(() =>
  lanesBy.value
    ? lanes.value.map((lane) => ({ ...lane, id: lane.key || 'none' }))
    : [{ id: 'all', key: NO_LANE, name: '', count: shownCount.value, columns: columns.value }],
);

/** The Display menu: swimlanes, none by default. */
const displayItems = computed<MenuItem[]>(() => {
  const group = t('board.lanes.label');
  return [
    {
      id: 'lanes:none',
      label: t('board.lanes.none'),
      group,
      type: 'radio',
      checked: !lanesBy.value,
    },
    ...LANES.map((lane) => ({
      id: `lanes:${lane}`,
      label: t(`board.lanes.${lane}`),
      group,
      type: 'radio' as const,
      checked: lanesBy.value === lane,
    })),
  ];
});
function onDisplay(choice: string) {
  const lane = choice.replace(/^lanes:/, '');
  void setQuery('lanes', LANES.includes(lane as Lane) ? lane : '');
}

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

function onCleared() {
  cleared = true;
}

usePageTitle(() =>
  project.value ? t('board.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const board = ref<HTMLElement>();

const UP = 'order:up';
const DOWN = 'order:down';

/** The item's column, in board order, within its swimlane when the board has them. */
function columnOf(item: Item): Item[] {
  const by = lanesBy.value;
  const source = by
    ? (lanes.value.find((lane) => lane.key === laneOf(item, by))?.columns ?? [])
    : columns.value;
  return source.find((c) => c.status.id === item.status_id)?.items ?? [];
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
    <ViewBar
      v-if="columns.length > 0 && projectItems.length > 0"
      :project="project"
      :statuses="statuses"
      :display="displayItems"
      @cleared="onCleared"
      @display="onDisplay"
    />
    <div v-if="columns.length > 0" ref="board" :class="{ lanes: lanesBy }">
      <component
        :is="lanesBy ? 'section' : 'div'"
        v-for="group in groups"
        :key="group.id"
        :class="{ lane: lanesBy }"
        :aria-labelledby="lanesBy ? `lane-${group.id}` : undefined"
      >
        <h2 v-if="lanesBy" :id="`lane-${group.id}`" class="lane-heading">
          {{ group.name }}
          <span class="count">{{ t('board.column.count', { count: group.count }) }}</span>
        </h2>
        <div class="board">
          <section
            v-for="column in group.columns"
            :key="`${group.id}-${column.status.id}`"
            class="column"
            :aria-labelledby="`column-${group.id}-${column.status.id}`"
          >
            <component
              :is="lanesBy ? 'h3' : 'h2'"
              :id="`column-${group.id}-${column.status.id}`"
              class="column-heading"
            >
              <StatusGlyph :category="column.status.category" />{{ column.name }}
              <span class="count">{{
                t('board.column.count', { count: column.items.length })
              }}</span>
            </component>
            <p v-if="column.items.length === 0" class="empty">{{ t('board.column.empty') }}</p>
            <ul v-else class="cards">
              <li v-for="item in column.items" :key="item.id" class="card" :data-item-id="item.id">
                <div class="card-top">
                  <component :is="lanesBy ? 'h4' : 'h3'" class="card-title">
                    <RouterLink
                      :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                      >{{ item.title }}</RouterLink
                    >
                  </component>
                  <MbMenuButton
                    v-if="!archived"
                    class="card-menu"
                    variant="quiet"
                    align="end"
                    :items="moveTargets(item)"
                    @select="move(item, $event)"
                  >
                    <MbIcon name="more" />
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
      </component>
      <p v-if="lanesBy && groups.length === 0" class="empty">{{ t('items.filter.none') }}</p>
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

.lanes {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
}

.lane-heading {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
  font-weight: 650;
}

.lane-heading .count {
  margin-inline-start: 0;
}

@media (forced-colors: active) {
  .card,
  .column {
    border: 1px solid CanvasText;
  }
}
</style>
