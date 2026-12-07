<script setup lang="ts">
import { computed } from 'vue';
import StatusGlyph from '../views/StatusGlyph.vue';

/**
 * Progress drawn as a strip of the status glyph: one tuft per item, fully grown when done, two
 * blades while in progress and one blade while waiting. With more items than `slots`, each tuft
 * stands for a share of the work instead, so the strip keeps its size. Decorative: the caller
 * says the same in words next to it.
 */
const props = withDefaults(
  defineProps<{
    done: number;
    inProgress: number;
    waiting: number;
    slots?: number;
    size?: 'md' | 'lg';
  }>(),
  { slots: 36, size: 'md' },
);

/** Splits `slots` in proportion to the counts, by largest remainder, never dropping a non-zero. */
function share(counts: number[], slots: number): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total <= slots) return counts;
  const exact = counts.map((count) => (count / total) * slots);
  const whole = exact.map((value, index) =>
    counts[index]! > 0 ? Math.max(1, Math.floor(value)) : 0,
  );
  let left = slots - whole.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest);
  for (const { index } of order) {
    if (left <= 0) break;
    if (counts[index]! > 0) {
      whole[index]! += 1;
      left -= 1;
    }
  }
  // Rounding a share up to 1 can overshoot; take the excess from the largest share.
  while (left < 0) {
    const largest = whole.indexOf(Math.max(...whole));
    whole[largest]! -= 1;
    left += 1;
  }
  return whole;
}

const tufts = computed(() => {
  const [done, inProgress, waiting] = share(
    [props.done, props.inProgress, props.waiting],
    props.slots,
  );
  return [
    ...Array.from({ length: done ?? 0 }, () => 'done'),
    ...Array.from({ length: inProgress ?? 0 }, () => 'in_progress'),
    ...Array.from({ length: waiting ?? 0 }, () => 'todo'),
  ];
});
</script>

<template>
  <span :class="['meadow', `meadow--${size}`]" aria-hidden="true">
    <StatusGlyph
      v-for="(category, index) in tufts"
      :key="index"
      :category="category"
      class="tuft"
      :style="{ '--tuft-index': index }"
    />
  </span>
</template>

<style scoped>
/* One row that always fits: on a narrow screen the tufts get smaller instead of wrapping. */
.meadow {
  display: grid;
  grid-auto-columns: minmax(0, 1.125rem);
  grid-auto-flow: column;
  justify-content: start;
  align-items: end;
}

.meadow--lg {
  grid-auto-columns: minmax(0, 1.375rem);
}

.meadow .tuft {
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 1;
}

/* The meadow grows in from the start, tuft after tuft, once, when the page opens. */
@media (prefers-reduced-motion: no-preference) {
  :root:not([data-motion]) .tuft {
    animation: grow var(--mb-duration-fast) var(--mb-ease-out) backwards;
    animation-delay: calc(min(var(--tuft-index), 36) * 12ms);
    transform-origin: 50% 100%;
  }
}

@keyframes grow {
  from {
    opacity: 0;
    transform: scaleY(0.2);
  }
}
</style>
