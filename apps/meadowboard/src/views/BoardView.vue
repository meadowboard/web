<script setup lang="ts">
import { announce, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref } from 'vue';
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
import LabelChips from './LabelChips.vue';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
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
const columns = computed(() =>
  statuses.value.map((status) => ({
    status,
    name: statusName(i18n, status),
    items: allItems.value
      .filter((item) => item.project_id === project.value?.id && item.status_id === status.id)
      .toSorted(compareRank),
  })),
);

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
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" />
    <p v-if="columns.length === 0" class="empty">{{ t('board.empty') }}</p>
    <div v-else ref="board" class="board">
      <section
        v-for="column in columns"
        :key="column.status.id"
        class="column"
        :aria-labelledby="`column-${column.status.id}`"
      >
        <h2 :id="`column-${column.status.id}`" class="column-heading">
          {{ column.name }}
          <span class="count">{{ t('board.column.count', { count: column.items.length }) }}</span>
        </h2>
        <p v-if="column.items.length === 0" class="empty">{{ t('board.column.empty') }}</p>
        <ul v-else class="cards">
          <li v-for="item in column.items" :key="item.id" class="card" :data-item-id="item.id">
            <h3 class="card-title">
              <RouterLink
                :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                >{{ item.title }}</RouterLink
              >
            </h3>
            <LabelChips :labels="ofItem(item)" />
            <p class="card-meta">
              <span v-if="item.number != null" class="id" translate="no">
                {{ project.key }}-{{ item.number }}
              </span>
              <span v-else>{{ t('items.numberPending') }}</span>
              <span>{{ t('items.priority', { priority: String(item.priority ?? 0) }) }}</span>
            </p>
            <MbMenuButton v-if="!archived" :items="moveTargets(item)" @select="move(item, $event)">
              <span aria-hidden="true">{{ t('board.move.button') }}</span>
              <span class="mb-visually-hidden">{{
                t('board.move.label', { title: item.title })
              }}</span>
            </MbMenuButton>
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
  grid-template-columns: repeat(auto-fill, minmax(min(16rem, 100%), 1fr));
  align-items: start;
  gap: var(--mb-space-4);
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
  padding: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-surface);
}

.column-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mb-space-2);
  margin: 0;
  font-size: var(--mb-font-size-md);
}

.count {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 400;
}

.cards {
  display: grid;
  gap: var(--mb-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.card {
  display: grid;
  gap: var(--mb-space-2);
  padding: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
}

.card-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.card-title a {
  color: var(--mb-color-link);
}

.card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.id {
  font-family: ui-monospace, monospace;
}

.empty {
  margin: 0;
  color: var(--mb-color-text-muted);
}
</style>
