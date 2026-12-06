<script setup lang="ts">
import WorkspaceNav from './WorkspaceNav.vue';

/** A workspace settings page: the grouped settings navigation beside the page's content. */
defineProps<{ showNav: boolean }>();
</script>

<template>
  <div v-if="showNav" class="settings">
    <WorkspaceNav class="settings-nav" />
    <div class="settings-page">
      <slot />
    </div>
  </div>
  <slot v-else />
</template>

<style scoped>
@media (width >= 56rem) {
  .settings {
    display: grid;
    grid-template-columns: 12rem minmax(0, 1fr);
    gap: var(--mb-space-8);
    align-items: start;
  }

  .settings-nav {
    position: sticky;
    inset-block-start: var(--mb-space-4);
  }
}
</style>
