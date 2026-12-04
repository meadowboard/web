<script setup lang="ts">
import { computed } from 'vue';

/** Priority 1 (urgent) to 4 (low), or 0 for none. Decorative: the caller shows its name. */
const props = defineProps<{ priority: number }>();
const filled = computed(() => (props.priority > 0 ? 5 - props.priority : 0));
</script>

<template>
  <svg
    :class="['priority-mark', { urgent: priority === 1 }]"
    viewBox="0 0 16 16"
    width="14"
    height="14"
    aria-hidden="true"
    focusable="false"
  >
    <rect
      v-for="bar in 4"
      :key="bar"
      :x="(bar - 1) * 4 + 0.5"
      :y="14 - bar * 3"
      width="2.6"
      :height="bar * 3"
      rx="1"
      :class="{ on: bar <= filled }"
    />
  </svg>
</template>

<style scoped>
.priority-mark {
  flex: none;
}

rect {
  fill: var(--mb-color-hairline);
}

rect.on {
  fill: currentcolor;
}

.urgent {
  color: var(--mb-color-danger);
}

@media (forced-colors: active) {
  rect {
    fill: GrayText;
  }

  rect.on {
    fill: CanvasText;
  }
}
</style>
