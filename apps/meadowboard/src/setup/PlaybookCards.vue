<script setup lang="ts">
import { RouterLink } from 'vue-router';
import type { PlaybookSummary } from '../connection/playbooks.ts';
import { useI18n } from '../i18n/index.ts';

/** The playbooks as cards, each one link to its question form. */
defineProps<{ playbooks: readonly PlaybookSummary[]; headingLevel: 2 | 3 }>();
const { t } = useI18n();
</script>

<template>
  <ul class="cards">
    <li v-for="playbook in playbooks" :key="playbook.id">
      <RouterLink class="card" :to="{ name: 'playbook', params: { playbookId: playbook.id } }">
        <component :is="`h${headingLevel}`" class="name">{{ playbook.name }}</component>
        <span class="description">{{ playbook.description }}</span>
        <span class="count">{{
          t('setup.questionCount', { count: playbook.questions.length })
        }}</span>
      </RouterLink>
    </li>
  </ul>
</template>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
  gap: var(--mb-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  block-size: 100%;
  box-sizing: border-box;
  padding: var(--mb-space-4);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background: var(--mb-color-raised);
  color: var(--mb-color-text);
  text-decoration: none;
}

@media (hover: hover) {
  .card:hover {
    border-color: var(--mb-color-text-muted);
  }
}

.name {
  margin: 0;
  font-size: var(--mb-font-size-base);
  font-weight: 650;
}

.description {
  color: var(--mb-color-text-muted);
}

.count {
  margin-block-start: auto;
  padding-block-start: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  color: var(--mb-color-text-muted);
}

@media (forced-colors: active) {
  .card {
    border-color: LinkText;
  }
}
</style>
