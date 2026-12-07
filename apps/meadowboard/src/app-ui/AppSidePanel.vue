<script setup lang="ts">
import { BridgeHost, frameUrl, sandboxFor, type BridgeContext } from '@meadowboard/app-bridge';
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { InstalledApp } from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Item, type Project } from '../workspace/index.ts';
import { appLocale, appMutationPolicy, bridgeRead, currentTheme, submitForApp } from './bridge.ts';

/**
 * An app's side panel on an item: its page in a sandboxed frame that talks to Meadowboard only
 * through the app bridge, with the person's session and the app's granted scopes
 * (specs/app-bridge.md).
 */
const props = defineProps<{
  app: InstalledApp;
  url: string;
  allowSameOrigin: boolean;
  item: Item;
  actorId: string;
}>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();
const router = useRouter();
const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');

const frame = ref<HTMLIFrameElement>();
const src = ref<string>();
const height = ref(160);
const state = ref<'loading' | 'ready' | 'failed'>('loading');
const name = computed(() => props.app.name || props.app.manifest_id);
const locale = computed(() => appLocale(i18n.locale.value, props.app.locales));

/** The high-risk change waiting for the person's yes or no. */
const asking = ref<{ name: string; resolve: (yes: boolean) => void }>();
const confirmOpen = computed({
  get: () => asking.value !== undefined,
  set: (open) => {
    if (!open) answer(false);
  },
});
function answer(yes: boolean) {
  asking.value?.resolve(yes);
  asking.value = undefined;
}

const context = (): BridgeContext => ({
  slot: 'item_side_panel',
  workspace_url: location.origin,
  project_id: props.item.project_id,
  item_id: props.item.id,
  actor_id: props.actorId,
});

let host: BridgeHost | undefined;
let themeObserver: MutationObserver | undefined;

onMounted(() => {
  host = new BridgeHost({
    window,
    frame: {
      get contentWindow() {
        return frame.value?.contentWindow ?? null;
      },
    },
    sameOrigin: props.allowSameOrigin ? new URL(props.url).origin : null,
    app: { id: props.app.id, manifest_id: props.app.manifest_id },
    scopes: props.app.granted_scopes,
    context: context(),
    theme: currentTheme(),
    locale: locale.value,
    read: (method, params) => bridgeRead(method, params),
    mutationPolicy: appMutationPolicy,
    confirm: (mutation) =>
      new Promise<boolean>((resolve) => {
        asking.value?.resolve(false);
        asking.value = { name: String(mutation.name), resolve };
      }),
    submit: (mutation) => submitForApp(props.app.id, mutation),
    navigate: (target) => {
      if ('item_id' in target) {
        const item = items.value.find((i) => i.id === target.item_id);
        const project = projects.value.find((p) => p.id === item?.project_id);
        if (item && project)
          void router.push({
            name: 'item',
            params: { projectKey: project.key, itemId: item.id },
          });
        return;
      }
      const project = projects.value.find((p) => p.id === target.project_id);
      if (project) void router.push({ name: 'project', params: { projectKey: project.key } });
    },
    notify: (message, tone) =>
      announce(t('apps.panel.says', { app: name.value, message }), {
        politeness: tone === 'danger' ? 'assertive' : 'polite',
      }),
    resize: (next) => {
      height.value = next;
    },
    currentHeight: () => height.value,
    close: () => undefined,
    isOnline: () => navigator.onLine,
    onReady: () => {
      state.value = 'ready';
    },
    onError: () => {
      state.value = 'failed';
    },
  });
  host.start();
  try {
    src.value = frameUrl(props.url, location.href, locale.value, currentTheme().name);
  } catch {
    state.value = 'failed';
  }
  // The person switching theme reaches the app too.
  themeObserver = new MutationObserver(() => host?.setTheme(currentTheme()));
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
});

watch(
  () => [props.item.id, props.item.project_id],
  () => host?.setContext(context()),
);
watch(
  () => props.item.version,
  () => {
    if (state.value === 'ready') host?.itemUpdated({ ...props.item });
  },
);
watch(locale, (next) => host?.setLocale(next));

onBeforeUnmount(() => {
  themeObserver?.disconnect();
  answer(false);
  host?.destroy();
});
</script>

<template>
  <section class="app-panel" :aria-labelledby="`${id}-name`" data-app-panel>
    <h3 :id="`${id}-name`" class="name" translate="no">{{ name }}</h3>
    <p v-if="state === 'loading'" class="status" aria-busy="true">{{ t('apps.panel.loading') }}</p>
    <p v-else-if="state === 'failed'" class="status">{{ t('apps.panel.failed', { app: name }) }}</p>
    <iframe
      v-if="src && state !== 'failed'"
      ref="frame"
      :class="['frame', { 'frame--hidden': state !== 'ready' }]"
      :src="src"
      :title="name"
      :sandbox="sandboxFor(allowSameOrigin)"
      referrerpolicy="no-referrer"
      :style="{ blockSize: `${height}px` }"
    ></iframe>
    <MbDialog
      v-model:open="confirmOpen"
      :title="t('apps.panel.confirm.title', { app: name })"
      :description="t('apps.panel.confirm.body', { app: name })"
      :close-label="t('apps.panel.confirm.close')"
    >
      <p class="change">
        {{ t('apps.panel.confirm.change') }} <code translate="no">{{ asking?.name }}</code>
      </p>
      <template #actions>
        <MbButton variant="secondary" autofocus @click="answer(false)">{{
          t('apps.panel.confirm.no')
        }}</MbButton>
        <MbButton @click="answer(true)">{{ t('apps.panel.confirm.yes') }}</MbButton>
      </template>
    </MbDialog>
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

.status {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.frame {
  display: block;
  inline-size: 100%;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md, 8px);
  background: var(--mb-color-surface);
}

/* Kept out of sight, not out of the page, so the app loads until it says it is ready. */
.frame--hidden {
  position: absolute;
  inline-size: 1px;
  block-size: 1px !important;
  overflow: hidden;
  clip-path: inset(50%);
}

.change {
  margin: 0;
}
</style>
