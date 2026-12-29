<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { useI18n } from '../i18n/index.ts';

/**
 * The breadcrumb of a page that has no project top bar: links to the pages above it, in muted
 * ink with chevrons between them, as in the project top bar. `current` names this page when the
 * heading below doesn't (an item's ID above its title); leave it out when the heading does.
 * `translate: false` keeps names and keys out of the browser's machine translation.
 */
defineProps<{
  links: { label: string; to: RouteLocationRaw; translate?: boolean }[];
  current?: string;
  currentTranslate?: boolean;
}>();

const { t } = useI18n();
</script>

<template>
  <nav :aria-label="t('nav.breadcrumb')" class="page-crumbs">
    <ol>
      <li v-for="(link, index) in links" :key="index">
        <MbIcon v-if="index > 0" name="chevron-end" class="separator" />
        <RouterLink :to="link.to" :translate="link.translate === false ? 'no' : undefined">{{
          link.label
        }}</RouterLink>
      </li>
      <li v-if="current" aria-current="page">
        <MbIcon name="chevron-end" class="separator" />
        <span :translate="currentTranslate === false ? 'no' : undefined">{{ current }}</span>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.page-crumbs ol {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.page-crumbs li {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

/* At least 24px tall, so each link is a comfortable target on its own. */
.page-crumbs a {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  border-radius: var(--mb-radius-xs);
  color: var(--mb-color-text-muted);
  text-decoration: none;
}

@media (hover: hover) {
  .page-crumbs a:hover {
    color: var(--mb-color-text);
    text-decoration: underline;
  }
}

.page-crumbs [aria-current='page'] {
  color: var(--mb-color-text);
  font-weight: 600;
}

.separator {
  --mb-icon-size: 0.875rem;

  color: var(--mb-color-text-subtle);
}

/* On a phone only the page above and this one, so the breadcrumb stays on one line. */
@media (width < 40rem) {
  .page-crumbs li:nth-last-child(n + 3),
  .page-crumbs li:nth-last-child(2) .separator {
    display: none;
  }
}
</style>
