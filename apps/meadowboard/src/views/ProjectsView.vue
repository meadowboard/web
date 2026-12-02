<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import NewProjectButton from './NewProjectButton.vue';

const { t, locale } = useI18n();
usePageTitle(() => t('projects.heading'));

const all = useRecords<Project>('project');
const sorted = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return all.value.toSorted((a, b) => collator.compare(a.name, b.name));
});
const projects = computed(() => sorted.value.filter((project) => !project.archived_at));
const archived = computed(() => sorted.value.filter((project) => project.archived_at));
</script>

<template>
  <div class="title-row">
    <h1 tabindex="-1">{{ t('projects.heading') }}</h1>
    <NewProjectButton />
  </div>
  <p v-if="projects.length === 0" class="empty">{{ t('projects.empty') }}</p>
  <ul v-else class="project-list">
    <li v-for="project in projects" :key="project.id">
      <RouterLink
        class="project-link"
        :to="{ name: 'project', params: { projectKey: project.key } }"
      >
        <span class="project-name">{{ project.name }}</span>{{ ' ' }}
        <span class="project-key" translate="no">{{ project.key }}</span>
      </RouterLink>
    </li>
  </ul>
  <details v-if="archived.length > 0" class="archived">
    <summary>{{ t('projects.archived', { count: archived.length }) }}</summary>
    <ul class="project-list">
      <li v-for="project in archived" :key="project.id">
        <RouterLink
          class="project-link"
          :to="{ name: 'project', params: { projectKey: project.key } }"
        >
          <span class="project-name">{{ project.name }}</span>{{ ' ' }}
          <span class="project-key" translate="no">{{ project.key }}</span>
        </RouterLink>
      </li>
    </ul>
  </details>
</template>

<style scoped>
.archived {
  margin-block-start: var(--mb-space-6);
}

.archived summary {
  display: flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  margin-block-end: var(--mb-space-2);
  font-weight: 600;
  cursor: pointer;
}

.archived summary::before {
  content: '▸';
  margin-inline-end: var(--mb-space-2);
}

.archived[open] summary::before {
  content: '▾';
}

.archived summary::-webkit-details-marker {
  display: none;
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-4);
}

.title-row h1 {
  margin: 0;
}

.project-list {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.project-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-4);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  color: var(--mb-color-text);
  text-decoration: none;
}

.project-link:hover {
  border-color: var(--mb-color-text);
}

.project-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.project-key {
  color: var(--mb-color-text-muted);
  font-family: ui-monospace, monospace;
}

.empty {
  color: var(--mb-color-text-muted);
}
</style>
