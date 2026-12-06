<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import type { Project } from '../workspace/index.ts';

/** The Automations section of a project's settings: what they are and where to manage them. */
defineProps<{ project: Project }>();

const { t } = useI18n();
</script>

<template>
  <section class="project-automations" aria-labelledby="settings-automations">
    <h2 id="settings-automations">{{ t('automations.heading') }}</h2>
    <p class="intro">{{ t('automations.intro') }}</p>
    <RouterLink :to="{ name: 'automations', query: { project: project.key } }">{{
      t('settings.automations.link', { project: project.name })
    }}</RouterLink>
  </section>
</template>

<style scoped>
.project-automations h2 {
  margin-block: 0 var(--mb-space-3);
}

.intro {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
}
</style>
