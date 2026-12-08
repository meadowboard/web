<script setup lang="ts">
import { useI18n } from '../i18n/index.ts';

defineProps<{
  /** The references (such as `WEB-3`) of the open items that block an item. */
  blockers: string[];
  /**
   * Also offers the blockers alone (in `data-short`), for a container with little room, such
   * as a list row on a phone, to show instead of the full words.
   */
  short?: boolean;
}>();

const i18n = useI18n();
const { t } = i18n;
</script>

<template>
  <p
    v-if="blockers.length > 0"
    class="blocked"
    :data-short="short ? i18n.list(blockers) : undefined"
  >
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M3.6 12.4 12.4 3.6" />
    </svg>
    <span>{{ t('items.blockedBy', { items: i18n.list(blockers) }) }}</span>
  </p>
</template>

<style scoped>
.blocked {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: var(--mb-space-1);
  margin: 0;
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-danger-surface);
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-xs);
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

@media (forced-colors: active) {
  .blocked {
    border: 1px solid CanvasText;
  }
}
</style>
