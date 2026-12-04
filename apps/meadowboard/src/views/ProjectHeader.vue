<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import type { Project } from '../workspace/index.ts';
import { SHARED_FILTERS } from './item-filters.ts';
import NewItemButton from './NewItemButton.vue';

defineProps<{ project: Project }>();
const { t } = useI18n();
const route = useRoute();

// The list and the board share their search and cycle filters, so switching keeps them.
const sharedQuery = computed(() =>
  Object.fromEntries(
    SHARED_FILTERS.filter((name) => typeof route.query[name] === 'string').map((name) => [
      name,
      route.query[name],
    ]),
  ),
);
</script>

<template>
  <nav :aria-label="t('nav.breadcrumb')" class="breadcrumb">
    <ol>
      <li>
        <RouterLink :to="{ name: 'projects' }">{{ t('projects.heading') }}</RouterLink>
      </li>
      <li aria-current="page">{{ project.name }}</li>
    </ol>
  </nav>
  <div class="title-row">
    <h1 tabindex="-1">{{ project.name }}</h1>
    <p v-if="project.archived_at" class="archived">{{ t('project.archivedBadge') }}</p>
    <NewItemButton v-else :project="project" />
  </div>
  <nav :aria-label="t('views.label')" class="views">
    <ul>
      <li>
        <RouterLink
          :to="{ name: 'project', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          {{ t('views.list') }}
        </RouterLink>
      </li>
      <li>
        <RouterLink
          :to="{ name: 'board', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          {{ t('views.board') }}
        </RouterLink>
      </li>
      <li>
        <RouterLink
          :to="{ name: 'settings', params: { projectKey: project.key } }"
          exact-active-class="current"
        >
          {{ t('views.settings') }}
        </RouterLink>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-3) var(--mb-space-4);
  margin-block-end: var(--mb-space-5);
}

.title-row h1 {
  margin: 0;
  margin-inline-end: auto;
  overflow-wrap: anywhere;
}

.archived {
  margin: 0;
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-3);
  border: 1px dashed var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.breadcrumb ol {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: 0 0 var(--mb-space-2);
  padding: 0;
  list-style: none;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.breadcrumb li + li::before {
  content: '/';
  margin-inline-end: var(--mb-space-2);
  color: var(--mb-color-border);
}

.breadcrumb a {
  color: var(--mb-color-text-muted);
}

.breadcrumb a:hover {
  color: var(--mb-color-text);
}

.views {
  margin-block-end: var(--mb-space-5);
}

.views ul {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1);
  margin: 0;
  padding: var(--mb-space-1);
  list-style: none;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

.views a {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  min-block-size: var(--mb-target-size-compact);
  padding-inline: var(--mb-space-4);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  text-decoration: none;
}

.views a:hover {
  color: var(--mb-color-text);
}

/* The current view is marked by a raised, outlined surface and weight, not colour alone. */
.views a.current {
  border-color: var(--mb-color-hairline);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
  font-weight: 650;
}

@media (forced-colors: active) {
  .views a.current {
    border: 2px solid Highlight;
  }
}
</style>
