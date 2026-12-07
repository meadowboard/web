<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { listApps, type InstalledApp } from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';
import type { Item } from '../workspace/index.ts';
import AppSidePanel from './AppSidePanel.vue';
import { loadMutationPolicies } from './bridge.ts';

/** The side panels installed apps add to an item, each in its own sandboxed frame. */
const props = defineProps<{ item: Item; actorId: string }>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();

const apps = ref<InstalledApp[]>([]);
watch(
  () => i18n.locale.value,
  async (locale) => {
    // Panels wait for the mutation catalogue, so the first change an app asks for is judged by it.
    const [next] = await Promise.all([listApps(fetch, locale), loadMutationPolicies()]);
    apps.value = next ?? apps.value;
  },
  { immediate: true },
);

/**
 * Apps whose side panel is a frame. Declarative panels need the server to call the app, which
 * clients cannot do yet.
 */
const panels = computed(() =>
  apps.value.flatMap((app) => {
    const panel = app.ui?.item_side_panel;
    return panel?.mode === 'iframe' && panel.url
      ? [{ app, url: panel.url, allowSameOrigin: panel.allow_same_origin }]
      : [];
  }),
);
</script>

<template>
  <section
    v-if="panels.length"
    class="app-panels"
    :aria-labelledby="`${id}-heading`"
    data-app-panels
  >
    <h2 :id="`${id}-heading`">{{ t('item.apps') }}</h2>
    <AppSidePanel
      v-for="panel in panels"
      :key="panel.app.id"
      :app="panel.app"
      :url="panel.url"
      :allow-same-origin="panel.allowSameOrigin"
      :item="item"
      :actor-id="actorId"
    />
  </section>
</template>
