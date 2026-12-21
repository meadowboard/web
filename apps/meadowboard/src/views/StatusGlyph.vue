<script setup lang="ts">
import { computed } from 'vue';

/**
 * The status category drawn as the logo's three grass blades, grown from seeds: three seeds for
 * backlog, one blade for to do, two in progress, three with the last one only outlined while in
 * review, all three when done, and seeds struck through
 * when cancelled. Each category has its own silhouette, so it reads without colour. Decorative:
 * the status name is always next to it or in the control's accessible name. It does not mirror
 * in right-to-left layouts.
 */
const props = defineProps<{ category: string }>();
const GROWN: Record<string, number> = { backlog: 0, todo: 1, in_progress: 2, review: 3, done: 3 };
const grown = computed(() => (props.category === 'cancelled' ? 0 : (GROWN[props.category] ?? 0)));
const BLADES = [
  'M2 14.5V10Q2 7 5 7V14.5Z',
  'M6.5 14.5V5Q6.5 1.5 9.5 1.5V14.5Z',
  'M11 14.5V7.5Q11 4.5 14 4.5V14.5Z',
];
const SEED_X = [2, 6.5, 11];
</script>

<template>
  <svg
    :class="['status-glyph', `status-glyph--${category}`]"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    <template v-for="(blade, index) in BLADES" :key="index">
      <path
        v-if="index < grown"
        :class="['blade', { 'blade--outline': category === 'review' && index === 2 }]"
        :d="blade"
      />
      <rect v-else class="seed" :x="SEED_X[index]" y="12" width="3" height="2.5" rx="1" />
    </template>
    <path v-if="category === 'cancelled'" class="strike" d="M2.5 13 13.5 3" />
  </svg>
</template>

<style scoped>
.status-glyph {
  flex: none;
  inline-size: var(--mb-icon-size);
  block-size: var(--mb-icon-size);
}

.seed {
  fill: var(--mb-color-status-track);
}

.blade {
  fill: var(--mb-color-status-fill);
}

/* To do: one blade, not yet growing, in ink rather than green. */
.status-glyph--todo .blade {
  fill: var(--mb-color-status-idle);
}

/* In review: the last blade is drawn but not yet filled in. */
.blade--outline {
  fill: none;
  stroke: var(--mb-color-status-fill);
  stroke-width: 1;
}

.strike {
  fill: none;
  stroke: var(--mb-color-status-track);
  stroke-width: 1.5;
  stroke-linecap: round;
}

@media (forced-colors: active) {
  .seed,
  .blade,
  .status-glyph--todo .blade {
    fill: CanvasText;
  }

  .blade--outline {
    fill: none;
    stroke: CanvasText;
  }

  .strike {
    stroke: CanvasText;
  }
}
</style>
