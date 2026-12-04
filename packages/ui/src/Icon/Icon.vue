<script setup lang="ts">
import { computed } from 'vue';
import { ICONS, MIRRORED, type IconName, type IconStroke } from './icons.ts';

/**
 * One icon from the Meadowboard set at `--mb-icon-size`, in the current text colour. Always
 * decorative: the control or text next to it carries the name.
 */
const props = defineProps<{ name: IconName }>();
const strokes = computed<readonly IconStroke[]>(() => ICONS[props.name]);
</script>

<template>
  <svg
    :class="['mb-icon', { 'mb-icon--mirror': MIRRORED.has(name) }]"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    <path
      v-for="(stroke, index) in strokes"
      :key="index"
      :d="stroke.d"
      :class="{ 'mb-icon__dot': stroke.dot, 'mb-icon__dashed': stroke.dashed }"
    />
  </svg>
</template>

<style>
.mb-icon {
  flex: none;
  inline-size: var(--mb-icon-size);
  block-size: var(--mb-icon-size);
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  vertical-align: middle;
}

.mb-icon__dot {
  fill: currentcolor;
  stroke: none;
}

.mb-icon__dashed {
  stroke-dasharray: 2.4 2;
}

[dir='rtl'] .mb-icon--mirror {
  transform: scaleX(-1);
}
</style>
