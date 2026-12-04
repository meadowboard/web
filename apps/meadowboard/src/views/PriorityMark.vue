<script setup lang="ts">
/**
 * Priority 1 (urgent) to 4 (low), or 0 for none, as chevrons: one for low, two for medium,
 * three for high, a dash for none, and a solid badge with "!" for urgent, which differs in shape
 * and fill, not just colour. Decorative: the caller shows the priority's name or puts it in the
 * control's accessible name.
 */
defineProps<{ priority: number }>();

/** Chevron apex heights for high (2), medium (3) and low (4). */
const CHEVRONS: Record<number, number[]> = { 2: [2.5, 6.5, 10.5], 3: [5.5, 9.5], 4: [7.5] };
const chevron = (apex: number) => `M4 ${apex + 3} 8 ${apex} 12 ${apex + 3}`;
</script>

<template>
  <svg
    :class="['priority-mark', { 'priority-mark--urgent': priority === 1 }]"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="priority === 1">
      <rect class="badge" x="1.5" y="1.5" width="13" height="13" rx="3.5" />
      <path class="bang" d="M8 4.5V9" />
      <circle class="bang-dot" cx="8" cy="11.5" r="0.9" />
    </template>
    <path
      v-for="apex in CHEVRONS[priority] ?? []"
      v-else-if="CHEVRONS[priority]"
      :key="apex"
      class="chevron"
      :d="chevron(apex)"
    />
    <path v-else class="none" d="M5 8H11" />
  </svg>
</template>

<style scoped>
.priority-mark {
  flex: none;
  inline-size: var(--mb-icon-size);
  block-size: var(--mb-icon-size);
  color: var(--mb-color-text-muted);
}

.chevron,
.none,
.bang {
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.none {
  stroke: var(--mb-color-status-track);
}

.badge {
  fill: var(--mb-color-danger-solid);
}

.bang {
  stroke: var(--mb-color-on-danger-solid);
}

.bang-dot {
  fill: var(--mb-color-on-danger-solid);
}

@media (forced-colors: active) {
  .priority-mark,
  .none {
    color: CanvasText;
    stroke: CanvasText;
  }

  .badge {
    fill: CanvasText;
  }

  .bang {
    stroke: Canvas;
  }

  .bang-dot {
    fill: Canvas;
  }
}
</style>
