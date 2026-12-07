<script setup lang="ts">
import { MbDialog, MbMenuButton, type MenuItem } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import { listApps, type InstalledApp } from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';
import type { Item } from '../workspace/index.ts';
import AppDeclarative from './AppDeclarative.vue';
import AppFrame from './AppFrame.vue';
import AppSidePanel from './AppSidePanel.vue';
import { loadMutationPolicies } from './bridge.ts';

/**
 * What installed apps add to an item: side panels, and actions that open the app in a dialog.
 * Each runs in its own sandboxed frame.
 */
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

/** Apps with a side panel, as a frame or as declarative UI the server renders. */
const panels = computed(() =>
  apps.value.flatMap((app) => {
    const panel = app.ui?.item_side_panel;
    if (panel?.mode !== 'declarative' && !panel?.url) return [];
    return [
      {
        app,
        mode: panel.mode,
        url: panel.url ?? '',
        allowSameOrigin: panel.allow_same_origin,
      },
    ];
  }),
);

/** Item actions, in app then manifest order. */
const actions = computed(() =>
  apps.value.flatMap((app) =>
    (app.ui?.item_actions ?? []).flatMap((action) =>
      action.mode === 'declarative' || action.url
        ? [{ key: `${app.id} ${action.id}`, app, action, url: action.url ?? '' }]
        : [],
    ),
  ),
);
const menu = computed<MenuItem[]>(() =>
  actions.value.map(({ key, app, action }) => ({
    id: key,
    label: action.label,
    group: app.name || app.manifest_id,
  })),
);

/** The action whose dialog is open. */
const running = ref<(typeof actions.value)[number]>();
const dialogOpen = computed({
  get: () => running.value !== undefined,
  set: (open) => {
    if (!open) running.value = undefined;
  },
});
function run(key: string) {
  running.value = actions.value.find((a) => a.key === key);
}
</script>

<template>
  <section
    v-if="panels.length || actions.length"
    class="app-panels"
    :aria-labelledby="`${id}-heading`"
    data-app-panels
  >
    <div class="heading">
      <h2 :id="`${id}-heading`">{{ t('item.apps') }}</h2>
      <MbMenuButton v-if="actions.length" :items="menu" align="end" @select="run">
        {{ t('apps.actions.menu') }}
      </MbMenuButton>
    </div>
    <AppSidePanel
      v-for="panel in panels"
      :key="panel.app.id"
      :app="panel.app"
      :url="panel.url"
      :mode="panel.mode"
      :allow-same-origin="panel.allowSameOrigin"
      :item="item"
      :actor-id="actorId"
    />
    <MbDialog
      v-model:open="dialogOpen"
      :title="running?.action.label ?? ''"
      :close-label="t('apps.actions.close')"
    >
      <AppDeclarative
        v-if="running?.action.mode === 'declarative'"
        :key="running.key"
        kind="item_action"
        :action-id="running.action.id"
        :app="running.app"
        :item="item"
      />
      <AppFrame
        v-else-if="running"
        :key="running.key"
        kind="item_action"
        :action-id="running.action.id"
        :size="running.action.size"
        :app="running.app"
        :url="running.url"
        :allow-same-origin="running.action.allow_same_origin"
        :item="item"
        :actor-id="actorId"
        @close="dialogOpen = false"
      />
    </MbDialog>
  </section>
</template>

<style scoped>
.heading {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  align-items: center;
  justify-content: space-between;
}
</style>
