<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';

/** The pages that manage the workspace itself, linked from one sidebar entry. */
const { t } = useI18n();
const PAGES = [
  { name: 'members', label: 'members.heading' },
  { name: 'agents', label: 'agents.heading' },
  { name: 'apps', label: 'apps.heading' },
  { name: 'models', label: 'models.heading' },
  { name: 'signInProviders', label: 'sso.heading' },
  { name: 'export', label: 'transfer.heading' },
] as const;
</script>

<template>
  <nav class="workspace-nav" :aria-label="t('workspace.nav')">
    <ul>
      <li v-for="page in PAGES" :key="page.name">
        <RouterLink :to="{ name: page.name }">{{ t(page.label) }}</RouterLink>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.workspace-nav {
  margin-block-end: var(--mb-space-6);
  border-block-end: 1px solid var(--mb-color-hairline);
}

ul {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}

a {
  display: inline-flex;
  align-items: center;
  min-block-size: 2.75rem;
  border-block-end: 2px solid transparent;
  color: var(--mb-color-text-muted);
  font-weight: 550;
  text-decoration: none;
}

a:hover {
  color: var(--mb-color-text);
}

a[aria-current='page'] {
  border-block-end-color: var(--mb-color-accent);
  color: var(--mb-color-text);
}

@media (forced-colors: active) {
  a[aria-current='page'] {
    border-block-end-color: Highlight;
  }
}
</style>
