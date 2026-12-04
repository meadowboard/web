<script setup lang="ts">
import { computed } from 'vue';

/**
 * The status category as three grass blades that fill in as work grows: none for backlog, one
 * for to do, two in progress, all three when done; cancelled is crossed out. Decorative: the
 * status name is always shown next to it.
 */
const props = defineProps<{ category: string }>();
const STAGES: Record<string, number> = { backlog: 0, todo: 1, in_progress: 2, done: 3 };
const filled = computed(() => STAGES[props.category] ?? 0);
</script>

<template>
  <svg
    class="status-glyph"
    viewBox="0 0 32 32"
    width="18"
    height="18"
    aria-hidden="true"
    focusable="false"
  >
    <path :class="{ on: filled >= 1 }" d="M4.5 29V20Q4.5 14.5 10 14.5V29Z" />
    <path :class="{ on: filled >= 2 }" d="M13.5 29V10Q13.5 3.5 19 3.5V29Z" />
    <path :class="{ on: filled >= 3 }" d="M22.5 29V15Q22.5 9.5 28 9.5V29Z" />
    <path v-if="category === 'cancelled'" class="cross" d="M3 26 29 6" />
  </svg>
</template>

<style scoped>
.status-glyph {
  flex: none;
}

path {
  fill: none;
  stroke: var(--mb-color-text-muted);
  stroke-width: 2;
  stroke-linejoin: round;
}

path.on {
  fill: var(--mb-color-person);
  stroke: var(--mb-color-person);
}

.cross {
  stroke: var(--mb-color-text-muted);
  stroke-linecap: round;
}

@media (forced-colors: active) {
  path {
    stroke: CanvasText;
  }

  path.on {
    fill: CanvasText;
    stroke: CanvasText;
  }
}
</style>
