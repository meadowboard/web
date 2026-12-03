<script setup lang="ts">
import { useI18n } from '../i18n/index.ts';

/** The references (such as `WEB-3`) of the open items that block an item. */
defineProps<{ blockers: string[] }>();

const i18n = useI18n();
const { t } = i18n;
</script>

<template>
  <p v-if="blockers.length > 0" class="blocked">
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M3.6 12.4 12.4 3.6" />
    </svg>
    <span>{{ t('items.blockedBy', { items: i18n.list(blockers) }) }}</span>
  </p>
</template>

<style scoped>
.blocked {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.blocked svg {
  inline-size: 1rem;
  block-size: 1rem;
  flex: none;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.5;
}
</style>
