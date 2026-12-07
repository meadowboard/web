<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import {
  renderAppUi,
  type AppUiNode,
  type AppUiRenderRequest,
  type InstalledApp,
} from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';
import type { Item } from '../workspace/index.ts';
import AppUiTree from './AppUiTree.vue';

/**
 * An app's declarative UI: the server asks the app for a tree of components and cleans it, and
 * this renders it with Meadowboard's own elements. A button sends its action and shows the tree
 * the app answers with (specs/app-manifest.md, Declarative UI).
 */
const props = defineProps<{
  app: InstalledApp;
  kind: 'item_side_panel' | 'item_action' | 'settings_page';
  /** The item, for the item slots. */
  item?: Item;
  /** The item action's id, for `item_action`. */
  actionId?: string;
}>();
const i18n = useI18n();
const { t } = i18n;

const root = ref<HTMLElement>();
const tree = ref<AppUiNode>();
const state = ref<'loading' | 'ready' | 'failed'>('loading');
const busy = ref(false);
const actionFailed = ref(false);
const name = computed(() => props.app.name || props.app.manifest_id);

function request(action?: string): AppUiRenderRequest {
  const extra = action ? { action } : {};
  if (props.kind === 'settings_page') return { slot: 'settings_page', ...extra };
  const itemId = props.item?.id ?? '';
  if (props.kind === 'item_action')
    return { slot: 'item_action', action_id: props.actionId ?? '', item_id: itemId, ...extra };
  return { slot: 'item_side_panel', item_id: itemId, ...extra };
}

async function render(action?: string) {
  busy.value = true;
  const answer = await renderAppUi(props.app.id, request(action), i18n.locale.value);
  busy.value = false;
  if (answer.kind === 'ok') {
    tree.value = answer.value.tree;
    state.value = 'ready';
    actionFailed.value = false;
  } else if (tree.value) {
    actionFailed.value = true;
  } else {
    state.value = 'failed';
  }
}

async function act(action: string) {
  await render(action);
  if (!actionFailed.value) announce(t('apps.ui.updated', { app: name.value }));
  // The pressed button may be gone from the new tree: keep focus in the app's UI.
  await nextTick();
  if (root.value && !root.value.contains(document.activeElement)) root.value.focus();
}

onMounted(() => void render());
// Item panels follow the item.
watch(
  () => props.item?.version,
  () => {
    if (state.value === 'ready' && !busy.value) void render();
  },
);
</script>

<template>
  <div
    ref="root"
    class="app-ui"
    tabindex="-1"
    :aria-busy="busy || undefined"
    :aria-label="name"
    role="group"
    data-app-ui
  >
    <p v-if="state === 'loading'" class="status">{{ t('apps.panel.loading') }}</p>
    <p v-else-if="state === 'failed'" class="status">{{ t('apps.panel.failed', { app: name }) }}</p>
    <AppUiTree v-else-if="tree" :node="tree" :busy="busy" @action="act" />
    <p v-if="actionFailed" class="status" role="alert">
      {{ t('apps.ui.actionFailed', { app: name }) }}
    </p>
  </div>
</template>

<style scoped>
.app-ui {
  display: grid;
  gap: var(--mb-space-2);
}

.app-ui:focus-visible {
  outline: 2px solid var(--mb-color-focus, currentcolor);
  outline-offset: 2px;
}

.status {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
