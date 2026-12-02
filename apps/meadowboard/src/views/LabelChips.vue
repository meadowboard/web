<script setup lang="ts">
import { useI18n } from '../i18n/index.ts';
import type { Label } from '../workspace/index.ts';

defineProps<{ labels: Label[] }>();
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
  gap: var(--mb-space-1);
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: 999px;
  font-size: var(--mb-font-size-sm);
  white-space: nowrap;
}

.swatch {
  inline-size: 0.625rem;
  block-size: 0.625rem;
  border-radius: 50%;
  flex: none;
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
