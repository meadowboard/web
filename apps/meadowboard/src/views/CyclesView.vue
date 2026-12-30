<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectCycles from './ProjectCycles.vue';
import ProjectHeader from './ProjectHeader.vue';

/** A project's cycles: the current one first, then upcoming and past ones. */
const props = defineProps<{ projectKey: string }>();
const { t } = useI18n();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));

usePageTitle(() =>
  project.value ? t('cycles.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);
</script>

<template>
  <div v-if="project">
    <ProjectHeader
      :project="project"
      :page="t('cycles.heading')"
      :help="t('settings.cycles.help')"
    />
    <ProjectCycles :project="project" :read-only="Boolean(project.archived_at)" page />
  </div>
  <NotFoundView v-else />
</template>
