<script setup lang="ts">
import { MbHelpTip } from '@meadowboard/ui';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import type { Project } from '../workspace/index.ts';

/** The Automations section of a project's settings: what they are and where to manage them. */
defineProps<{ project: Project }>();

const { t } = useI18n();
</script>

<template>
  <section class="project-automations" aria-labelledby="settings-automations">
    <div class="with-help">
      <h2 id="settings-automations">{{ t('automations.heading') }}</h2>
      <MbHelpTip
        :label="t('help.about', { topic: t('automations.heading') })"
        :text="t('automations.intro')"
      />
    </div>
    <RouterLink :to="{ name: 'automations', query: { project: project.key } }">{{
      t('settings.automations.link', { project: project.name })
    }}</RouterLink>
  </section>
</template>
