<script setup lang="ts">
import { computed, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import { useAccount } from '../connection/account.ts';
import FirstRun from '../setup/FirstRun.vue';
import NewProjectButton from './NewProjectButton.vue';
import { useProgress } from './progress.ts';

const { t, locale } = useI18n();
const id = useId();
usePageTitle(() => t('projects.heading'));

const account = useAccount();
const all = useRecords<Project>('project');
const sorted = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return all.value.toSorted((a, b) => collator.compare(a.name, b.name));
});
const projects = computed(() => sorted.value.filter((project) => !project.archived_at));
const archived = computed(() => sorted.value.filter((project) => project.archived_at));

/** Open (not done or cancelled) and done items per project. */
const progress = useProgress((item) => item.project_id);
function progressText(project: Project): string {
  const counts = progress.value.get(project.id);
  return counts && counts.open + counts.done > 0
    ? t('projects.progress', { ...counts })
    : t('projects.progressEmpty');
}
</script>

<template>
  <div class="title-row">
    <h1 tabindex="-1">{{ t('projects.heading') }}</h1>
    <NewProjectButton />
  </div>
  <FirstRun v-if="account && sorted.length === 0" />
  <p v-else-if="projects.length === 0" class="empty">{{ t('projects.empty') }}</p>
  <ul v-else class="project-list">
    <li v-for="project in projects" :key="project.id">
      <!-- The counts describe the link rather than name it, so the name stays short. -->
      <RouterLink
        class="project-link"
        :to="{ name: 'project', params: { projectKey: project.key } }"
        :aria-describedby="`${id}-${project.id}`"
      >
        <span class="project-title">
          <span class="project-name">{{ project.name }}</span>{{ ' ' }}
          <span :id="`${id}-${project.id}`" class="project-progress" aria-hidden="true">{{
            progressText(project)
          }}</span>
        </span>
        {{ ' ' }}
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
  min-block-size: var(--mb-control-md);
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
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-6);
}

.title-row h1 {
  margin: 0;
  margin-inline-end: auto;
}

.project-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(18rem, 100%), 1fr));
  gap: var(--mb-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.project-link {
  display: flex;
  flex-direction: column-reverse;
  align-items: flex-start;
  justify-content: flex-end;
  gap: var(--mb-space-4);
  box-sizing: border-box;
  block-size: 100%;
  min-block-size: var(--mb-control-md);
  padding: var(--mb-space-5);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
  text-decoration: none;
  transition: border-color var(--mb-duration-fast);
}

.project-link:hover {
  border-color: var(--mb-color-border);
}

.project-link:hover .project-name {
  text-decoration: underline;
}

.project-title {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.project-progress {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.project-name {
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-lg);
  font-weight: 650;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.project-key {
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

.empty {
  color: var(--mb-color-text-muted);
}
</style>
