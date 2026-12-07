<script setup lang="ts">
import { useI18n } from '../i18n/index.ts';
import type { Label } from '../workspace/index.ts';

defineProps<{ labels: Pick<Label, 'id' | 'name' | 'color'>[] }>();
const { t } = useI18n();
</script>

<template>
  <ul v-if="labels.length > 0" class="labels" :aria-label="t('labels.listLabel')">
    <li v-for="label in labels" :key="label.id" class="label">
      <span
        class="swatch"
        :style="{ backgroundColor: `var(--mb-label-${label.color})` }"
        aria-hidden="true"
      ></span>
      {{ label.name }}
    </li>
  </ul>
</template>

<style scoped>
.labels {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.label {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  white-space: nowrap;
}

.swatch {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 0.125rem;
  flex: none;
}

@media (forced-colors: active) {
  .label {
    border: 1px solid CanvasText;
  }

  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
