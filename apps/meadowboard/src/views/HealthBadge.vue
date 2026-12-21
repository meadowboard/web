<script setup lang="ts">
import type { ProjectHealth } from '../connection/project-health.ts';
import { useI18n } from '../i18n/index.ts';

/**
 * A project's health, as an update says it. The words carry it; the mark's shape (filled,
 * hollow, square) and colour only repeat it.
 */
defineProps<{ health: ProjectHealth }>();
const { t } = useI18n();
</script>

<template>
  <span :class="['health', `health--${health}`]">
    <span class="health-mark" aria-hidden="true"></span>
    {{ t(`projects.health.${health}`) }}
  </span>
</template>

<style scoped>
.health {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 550;
  white-space: nowrap;
}

.health-mark {
  box-sizing: border-box;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border: 2px solid currentcolor;
  border-radius: 50%;
}

.health--on_track .health-mark {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-accent);
}

.health--off_track {
  color: var(--mb-color-danger);
}

.health--off_track .health-mark {
  border-radius: var(--mb-radius-xs);
  background-color: currentcolor;
}

@media (forced-colors: active) {
  .health-mark {
    border-color: CanvasText;
  }

  .health--on_track .health-mark,
  .health--off_track .health-mark {
    background-color: CanvasText;
  }
}
</style>
