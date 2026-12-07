<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import LabelChips from '../views/LabelChips.vue';
import PriorityMark from '../views/PriorityMark.vue';
import StatusGlyph from '../views/StatusGlyph.vue';
import type { PublicItem } from './api.ts';
import { statusLabel } from './format.ts';
import { buildBoard } from './roadmap.ts';
import { usePublicProject } from './state.ts';

/**
 * The board of a public project, read only: a column per status with its items as cards. Done
 * shows only the most recently finished items, so an old project's board stays short.
 */
const i18n = useI18n();
const { t } = i18n;
const { snapshot } = usePublicProject();
const data = computed(() => snapshot.value!);
const key = computed(() => data.value.project.key);
const columns = computed(() => buildBoard(data.value));
const labels = computed(() => new Map(data.value.labels.map((label) => [label.id, label])));
const labelsOf = (item: PublicItem) =>
  item.label_ids.flatMap((id) => {
    const label = labels.value.get(id);
    return label ? [label] : [];
  });
</script>

<template>
  <section class="board-wrap" aria-labelledby="public-board-heading">
    <h2 id="public-board-heading" class="mb-visually-hidden">{{ t('public.view.board') }}</h2>
    <p v-if="columns.length === 0" class="empty">{{ t('public.board.empty') }}</p>
    <!-- The board scrolls sideways; as a focusable region keyboard users can scroll it too. -->
    <div
      v-else
      class="board"
      role="region"
      tabindex="0"
      :aria-label="t('public.board.region', { project: data.project.name })"
    >
      <section
        v-for="column in columns"
        :key="column.status.id"
        class="column"
        :aria-labelledby="`column-${column.status.id}`"
      >
        <h3 :id="`column-${column.status.id}`" class="column-heading">
          <StatusGlyph :category="column.status.category" />
          <span class="column-name">{{ statusLabel(i18n, column.status) }}</span>
          <span class="column-count">{{ t('public.count', { count: column.total }) }}</span>
        </h3>
        <ol v-if="column.items.length" class="cards">
          <li v-for="item in column.items" :key="item.id" class="card">
            <RouterLink
              class="card-title"
              :to="{
                name: 'public-item',
                params: { projectKey: key, number: String(item.number) },
              }"
            >
              {{ item.title }}
            </RouterLink>
            <LabelChips :labels="labelsOf(item)" />
            <p class="card-meta">
              <span class="ref" translate="no">{{ key }}-{{ item.number }}</span>
              <span v-if="item.priority" class="priority">
                <PriorityMark :priority="item.priority" />
                {{ t('items.priority', { priority: item.priority }) }}
              </span>
            </p>
          </li>
        </ol>
        <p v-else class="column-empty">{{ t('public.board.columnEmpty') }}</p>
        <p v-if="column.total > column.items.length" class="column-more">
          {{ t('public.board.doneMore', { count: column.total - column.items.length }) }}
        </p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.board-wrap {
  /* The board runs to the edges of the page; its first column lines up with the gutter. */
  margin-inline: calc(-1 * var(--public-gutter));
}

.board {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-3);
  overflow-x: auto;
  padding-block-end: var(--mb-space-4);
  padding-inline: var(--public-gutter);
  scroll-padding-inline: var(--public-gutter);
  scroll-snap-type: inline mandatory;
  overscroll-behavior-inline: contain;
}

.board:focus-visible {
  outline: var(--mb-focus-ring-width, 0.125rem) solid var(--mb-color-focus);
  outline-offset: -0.125rem;
}

.column {
  flex: none;
  display: grid;
  gap: var(--mb-space-2);
  inline-size: min(85vw, 20rem);
  padding: var(--mb-space-2);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-sunken);
  scroll-snap-align: start;
}

@media (width >= 40rem) {
  .column {
    inline-size: var(--mb-board-column-width, 17rem);
  }
}

.column-heading {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  margin: 0;
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-1-5);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.column-name {
  flex: 1;
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.column-count {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 450;
  font-variant-numeric: tabular-nums;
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
  position: relative;
  display: grid;
  gap: var(--mb-space-2);
  padding: var(--mb-card-padding);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-1);
}

.card:hover {
  border-color: var(--mb-color-border);
}

.card-title {
  color: var(--mb-color-text);
  font-weight: 500;
  text-decoration: none;
  overflow-wrap: anywhere;
  -webkit-tap-highlight-color: transparent;
}

/* The whole card opens the item; the link stays the only control in it. */
.card-title::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.card-title:focus-visible {
  outline: none;
}

.card-title:focus-visible::after {
  outline: var(--mb-focus-ring-width, 0.125rem) solid var(--mb-color-focus);
  outline-offset: 0.125rem;
}

.card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.ref {
  font-family: var(--mb-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.priority {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.column-empty,
.column-more,
.empty {
  margin: 0;
  padding-inline: var(--mb-space-1-5);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

@media (forced-colors: active) {
  .column,
  .card {
    border: 1px solid CanvasText;
  }
}
</style>
