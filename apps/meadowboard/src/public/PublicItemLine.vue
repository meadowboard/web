<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import StatusGlyph from '../views/StatusGlyph.vue';
import type { PublicItem } from './api.ts';

/** One item in a roadmap list: its status as a glyph, its title as a link, its reference. */
defineProps<{ item: PublicItem; projectKey: string; category: string; statusName: string }>();
const { t } = useI18n();
</script>

<template>
  <li class="line">
    <StatusGlyph :category="category" />
    <RouterLink
      class="title"
      :to="{ name: 'public-item', params: { projectKey, number: String(item.number) } }"
    >
      {{ item.title }}
      <span class="mb-visually-hidden">{{ t('public.statusSuffix', { status: statusName }) }}</span>
    </RouterLink>
    <span class="ref" translate="no">{{ projectKey }}-{{ item.number }}</span>
  </li>
</template>

<style scoped>
.line {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: baseline;
  gap: var(--mb-space-2);
  padding-block: var(--mb-space-1-5);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.line:last-child {
  border-block-end: 0;
}

.line :deep(.status-glyph) {
  align-self: center;
}

.title {
  min-inline-size: 0;
  color: var(--mb-color-text);
  font-weight: 500;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.title:hover {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.ref {
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
