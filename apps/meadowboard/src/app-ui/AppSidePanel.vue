<script setup lang="ts">
import { computed, useId } from 'vue';
import type { InstalledApp } from '../connection/apps.ts';
import type { Item } from '../workspace/index.ts';
import AppDeclarative from './AppDeclarative.vue';
import AppFrame from './AppFrame.vue';

/** An app's side panel on an item, under the app's name. */
const props = defineProps<{
  app: InstalledApp;
  mode: 'iframe' | 'declarative';
  /** The frame's URL, for `iframe`. */
  url: string;
  allowSameOrigin: boolean;
  item: Item;
  actorId: string;
}>();
const id = useId();
const name = computed(() => props.app.name || props.app.manifest_id);
</script>

<template>
  <section class="app-panel" :aria-labelledby="`${id}-name`" data-app-panel>
    <h3 :id="`${id}-name`" class="name" translate="no">{{ name }}</h3>
    <AppDeclarative v-if="mode === 'declarative'" kind="item_side_panel" :app="app" :item="item" />
    <AppFrame
      v-else
      kind="item_side_panel"
      :app="app"
      :url="url"
      :allow-same-origin="allowSameOrigin"
      :item="item"
      :actor-id="actorId"
    />
  </section>
</template>

<style scoped>
.app-panel {
  margin-block-start: var(--mb-space-5);
}

.name {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}
</style>
