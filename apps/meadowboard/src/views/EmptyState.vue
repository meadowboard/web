<script setup lang="ts">
/**
 * What a page or region shows when it has nothing in it yet: the blade motif at a large size,
 * a short heading, one sentence and an optional action. The blades say something: seeds for
 * "nothing yet", all three grown for "all clear". The drawing is decorative.
 */
withDefaults(
  defineProps<{
    heading: string;
    /**
     * Seeds for nothing yet, one blade for a start, all three for nothing left to do. None
     * draws the smaller state used when filters hide everything: no drawing, a smaller heading.
     */
    blades?: 'seeds' | 'one' | 'all' | 'none';
    /**
     * The heading's level: 1 when the state is the whole page (it keeps the page heading's size
     * and takes focus after navigation), 2 under a page heading, 3 inside a section.
     */
    level?: 1 | 2 | 3;
  }>(),
  { blades: 'seeds', level: 2 },
);
// The status glyph's blades, drawn large. Blades not grown yet are drawn faintly in the track
// colour, so the shape still reads as the meadow rather than a row of dots.
const BLADES = [
  'M2 14.5V10Q2 7 5 7V14.5Z',
  'M6.5 14.5V5Q6.5 1.5 9.5 1.5V14.5Z',
  'M11 14.5V7.5Q11 4.5 14 4.5V14.5Z',
];
const GROWN = { seeds: 0, one: 1, all: 3, none: 0 } as const;
</script>

<template>
  <div class="empty-state" :class="{ compact: blades === 'none' }">
    <svg
      v-if="blades !== 'none'"
      class="art"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        v-for="(blade, index) in BLADES"
        :key="index"
        :d="blade"
        :class="index < GROWN[blades] ? 'grown' : 'seed'"
      />
    </svg>
    <h1 v-if="level === 1" tabindex="-1">{{ heading }}</h1>
    <component :is="`h${level}`" v-else class="heading">{{ heading }}</component>
    <p v-if="$slots.default" class="body"><slot /></p>
    <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
  </div>
</template>

<style scoped>
/* Start-aligned, like the content it stands in for, and kept to a readable measure. */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-2);
  max-inline-size: 26rem;
  padding-block: var(--mb-space-4);
}

.art {
  inline-size: 3.5rem;
  block-size: 3.5rem;
  margin-block-end: var(--mb-space-1);
}

.seed {
  fill: var(--mb-color-status-track);
  opacity: 0.45;
}

.grown {
  fill: var(--mb-color-status-fill);
}

@media (forced-colors: active) {
  .seed,
  .grown {
    fill: CanvasText;
  }

  .seed {
    opacity: 0.4;
  }
}

h1 {
  margin: 0;
}

.heading {
  margin: 0;
  font-size: var(--mb-font-size-lg);
  font-weight: 600;
  line-height: var(--mb-line-height-lg, 1.4);
}

.compact {
  gap: var(--mb-space-1);
  padding-block: var(--mb-space-3);
}

.compact .heading {
  font-size: var(--mb-font-size-sm);
}

.body {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-2);
}
</style>
