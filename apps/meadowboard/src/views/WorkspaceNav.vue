<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';

/**
 * The workspace settings, in groups. From 56rem it is a column at the inline start; below
 * that, a disclosure whose summary names the current page.
 */
const { t } = useI18n();
const route = useRoute();

interface Page {
  name: string;
  label: string;
}

const GROUPS: { id: string; label: string; pages: Page[] }[] = [
  {
    id: 'workspace',
    label: 'workspace.group.workspace',
    pages: [
      { name: 'setup', label: 'setup.heading' },
      { name: 'fields', label: 'fields.heading' },
      { name: 'automations', label: 'automations.heading' },
      { name: 'general', label: 'general.heading' },
    ],
  },
  {
    id: 'people',
    label: 'workspace.group.people',
    pages: [
      { name: 'members', label: 'members.heading' },
      { name: 'agents', label: 'agents.heading' },
    ],
  },
  {
    id: 'connections',
    label: 'workspace.group.connections',
    pages: [
      { name: 'apps', label: 'apps.heading' },
      { name: 'models', label: 'models.heading' },
      { name: 'signInProviders', label: 'sso.heading' },
    ],
  },
  {
    id: 'data',
    label: 'workspace.group.data',
    pages: [
      { name: 'export', label: 'transfer.heading' },
      { name: 'erasure', label: 'erasure.heading' },
    ],
  },
];

const current = computed<Page | undefined>(() =>
  GROUPS.flatMap((group) => group.pages).find((page) => page.name === route.name),
);
</script>

<template>
  <nav class="workspace-nav" :aria-label="t('workspace.nav')">
    <div class="wide">
      <div v-for="group in GROUPS" :key="group.id" class="group">
        <p :id="`settings-group-${group.id}`" class="group-label">{{ t(group.label) }}</p>
        <ul :aria-labelledby="`settings-group-${group.id}`">
          <li v-for="page in group.pages" :key="page.name">
            <RouterLink :to="{ name: page.name }">{{ t(page.label) }}</RouterLink>
          </li>
        </ul>
      </div>
    </div>
    <details class="picker">
      <summary>
        <span>{{
          current ? t('workspace.picker', { page: t(current.label) }) : t('workspace.nav')
        }}</span>
        <MbIcon name="chevron-down" class="chevron" />
      </summary>
      <div v-for="group in GROUPS" :key="group.id" class="group">
        <p :id="`settings-picker-${group.id}`" class="group-label">{{ t(group.label) }}</p>
        <ul :aria-labelledby="`settings-picker-${group.id}`">
          <li v-for="page in group.pages" :key="page.name">
            <RouterLink :to="{ name: page.name }">{{ t(page.label) }}</RouterLink>
          </li>
        </ul>
      </div>
    </details>
  </nav>
</template>

<style scoped>
.group + .group {
  margin-block-start: var(--mb-space-4);
}

.group-label {
  margin: 0 0 var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

a {
  display: flex;
  align-items: center;
  min-block-size: 2.75rem;
  padding-inline: var(--mb-space-3);
  border-inline-start: 2px solid transparent;
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text-muted);
  font-weight: 550;
  text-decoration: none;
}

@media (hover: hover) {
  a:hover {
    background: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

a[aria-current='page'] {
  border-inline-start-color: var(--mb-color-accent);
  color: var(--mb-color-text);
}

.picker {
  display: none;
}

summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
  min-block-size: 2.75rem;
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  font-weight: 550;
  cursor: pointer;
  list-style: none;
}

summary::-webkit-details-marker {
  display: none;
}

.picker[open] .chevron {
  rotate: 180deg;
}

.picker[open] > .group:first-of-type {
  margin-block-start: var(--mb-space-3);
}

@media (width < 56rem) {
  .wide {
    display: none;
  }

  .picker {
    display: block;
    margin-block-end: var(--mb-space-6);
  }
}

@media (forced-colors: active) {
  a[aria-current='page'] {
    border-inline-start-color: Highlight;
  }
}
</style>
