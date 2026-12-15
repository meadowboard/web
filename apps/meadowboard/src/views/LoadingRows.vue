<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * Placeholder rows while the workspace is copied to this device for the first time. They
 * appear only after 200ms, so a quick load shows nothing; the caption says what is happening.
 * The rows are decorative; the region around them is marked busy.
 */
withDefaults(defineProps<{ label: string; rows?: number }>(), { rows: 5 });

const shown = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  timer = setTimeout(() => (shown.value = true), 200);
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="loading-rows" aria-busy="true" data-loading>
    <template v-if="shown">
      <p class="caption" role="status">{{ label }}</p>
      <div v-for="row in rows" :key="row" class="row" aria-hidden="true">
        <span class="block short"></span>
        <span class="block" :style="{ inlineSize: `${40 + ((row * 17) % 35)}%` }"></span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.loading-rows {
  display: flex;
  flex-direction: column;
  max-inline-size: 48rem;
}

.caption {
  margin: 0 0 var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.row {
  display: flex;
  align-items: center;
  gap: var(--mb-space-3);
  min-block-size: var(--mb-row-height, 2.25rem);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.block {
  block-size: 0.75rem;
  border-radius: var(--mb-radius-xs);
  background-color: var(--mb-color-hover);
}

.short {
  inline-size: 3rem;
  flex: none;
}

@media (forced-colors: active) {
  .block {
    background-color: GrayText;
  }
}
</style>
