<script setup lang="ts">
import { MbIcon, MbIconButton } from '@meadowboard/ui';
import { computed, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords } from '../workspace/index.ts';
import type { Project, SavedView } from '../workspace/records.ts';
import EmptyState from './EmptyState.vue';
import { useFavorites } from './favorites.ts';
import { LAYOUT_ICONS, viewLocation } from './saved-views.ts';

const { t } = useI18n();
usePageTitle(() => t('viewsPage.heading'));
const id = useId();

const projects = useRecords<Project>('project');
const views = useRecords<SavedView>('view');
const favorites = useFavorites();

const LAYOUT_LABELS = {
  list: 'views.list',
  board: 'views.board',
  table: 'views.table',
  timeline: 'views.timeline',
  calendar: 'views.calendar',
} as const;

/** Saved views of every open project, grouped by project, both in name order. */
const groups = computed(() =>
  projects.value
    .filter((project) => !project.archived_at)
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
    .map((project) => ({
      project,
      views: views.value
        .filter((view) => view.scope?.kind === 'project' && view.scope.id === project.id)
        .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    }))
    .filter((group) => group.views.length > 0),
);
</script>

<template>
  <h1 tabindex="-1">{{ t('viewsPage.heading') }}</h1>
  <p class="intro">{{ t('viewsPage.intro') }}</p>
  <EmptyState v-if="groups.length === 0" :heading="t('viewsPage.emptyHeading')">{{
    t('viewsPage.emptyBody')
  }}</EmptyState>
  <section
    v-for="{ project, views: projectViews } in groups"
    :key="project.id"
    :aria-labelledby="`${id}-${project.id}`"
    :data-project="project.key"
  >
    <h2 :id="`${id}-${project.id}`" class="group-title">
      <span class="key" translate="no">{{ project.key }}</span>
      {{ ' ' }}
      <span translate="no">{{ project.name }}</span>
    </h2>
    <ul class="list">
      <li v-for="view in projectViews" :key="view.id" class="view" :data-view="view.id">
        <MbIcon :name="LAYOUT_ICONS[view.layout]" />
        <RouterLink :to="viewLocation(view, project)" class="name" translate="no">{{
          view.name
        }}</RouterLink>
        <span class="meta">{{
          t('viewsPage.meta', {
            layout: t(LAYOUT_LABELS[view.layout]),
            shared: view.shared ? 'yes' : 'no',
          })
        }}</span>
        <MbIconButton
          icon="star"
          size="sm"
          :label="t('viewsPage.favorite', { name: view.name })"
          :pressed="favorites.isFavorite('view', view.id)"
          @update:pressed="favorites.setFavorite('view', view.id, $event, view.name)"
        />
      </li>
    </ul>
  </section>
</template>

<style scoped>
h1 {
  margin: 0;
}

.intro {
  max-inline-size: 40rem;
  margin-block: var(--mb-space-2) var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

section + section {
  margin-block-start: var(--mb-space-5);
}

.group-title {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
}

.key {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-sm);
  font-weight: 400;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.view {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: var(--mb-control-lg);
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
}

.name {
  flex: 1 1 10rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  color: var(--mb-color-text);
  font-weight: 600;
  text-decoration: none;
}

@media (hover: hover) {
  .name:hover {
    text-decoration: underline;
  }
}

.meta {
  font-size: var(--mb-font-size-sm);
}
</style>
