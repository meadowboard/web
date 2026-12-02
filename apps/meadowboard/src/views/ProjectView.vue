<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import NotFoundView from './NotFoundView.vue';

const props = defineProps<{ projectKey: string }>();
const { t } = useI18n();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
usePageTitle(() => project.value?.name ?? t('notFound.heading'));
</script>

<template>
  <template v-if="project">
    <nav :aria-label="t('nav.breadcrumb')" class="breadcrumb">
      <ol>
        <li>
          <RouterLink :to="{ name: 'projects' }">{{ t('projects.heading') }}</RouterLink>
        </li>
        <li aria-current="page">{{ project.name }}</li>
      </ol>
    </nav>
    <h1 tabindex="-1">{{ project.name }}</h1>
    <p class="empty">{{ t('items.empty') }}</p>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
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

.empty {
  color: var(--mb-color-text-muted);
}
</style>
