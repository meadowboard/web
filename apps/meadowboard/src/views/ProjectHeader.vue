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
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-3);
}

.title-row h1 {
  margin: 0;
  overflow-wrap: anywhere;
}

.archived {
  margin: 0;
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: 999px;
  color: var(--mb-color-text-muted);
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
}

.breadcrumb li + li::before {
  content: '/';
  margin-inline-end: var(--mb-space-2);
}

.breadcrumb a {
  color: var(--mb-color-link);
}

.views ul {
  display: flex;
  gap: var(--mb-space-2);
  margin: 0 0 var(--mb-space-4);
  padding: 0;
  list-style: none;
  border-block-end: 1px solid var(--mb-color-border);
}

.views a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-3);
  border-block-end: 3px solid transparent;
  color: var(--mb-color-text);
  text-decoration: none;
}

.views a:hover {
  text-decoration: underline;
}

/* The current view is marked by a bar and weight, not colour alone. */
.views a.current {
  border-block-end-color: var(--mb-color-accent);
  font-weight: 600;
}

@media (forced-colors: active) {
  .views a.current {
    border-block-end-color: Highlight;
  }
}
</style>
