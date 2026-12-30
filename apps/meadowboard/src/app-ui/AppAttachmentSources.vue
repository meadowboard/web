<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, ref, watch } from 'vue';
import { useAccount } from '../connection/account.ts';
import { listApps, type InstalledApp } from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Item } from '../workspace/index.ts';
import AppFrame from './AppFrame.vue';
import { loadMutationPolicies } from './bridge.ts';

/**
 * Buttons that add an attachment from an installed app: the app's picker opens in a dialog, and
 * the file the person picks there is added to the item as a link, by the person
 * (specs/app-bridge.md, dialog.close).
 */
const props = defineProps<{ itemId: string }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const account = useAccount();
const items = useRecords<Item>('item');
const item = computed(() => items.value.find((i) => i.id === props.itemId));

const apps = ref<InstalledApp[]>([]);
watch(
  () => i18n.locale.value,
  async (locale) => {
    if (!account) return;
    const [next] = await Promise.all([listApps(fetch, locale), loadMutationPolicies()]);
    apps.value = next ?? apps.value;
  },
  { immediate: true },
);

const sources = computed(() =>
  apps.value.flatMap((app) => {
    const source = app.ui?.attachment_source;
    return source
      ? [
          {
            app,
            label: source.label,
            url: source.picker_url,
            sameOrigin: source.allow_same_origin ?? false,
          },
        ]
      : [];
  }),
);

/** The source whose picker is open. */
const picking = ref<(typeof sources.value)[number]>();
const open = computed({
  get: () => picking.value !== undefined,
  set: (next) => {
    if (!next) picking.value = undefined;
  },
});

async function picked(result: unknown) {
  picking.value = undefined;
  // Closed without picking a file.
  if (result === undefined) return;
  // The bridge has checked the pick: https links, a name and a type.
  const pick = result as { url: string; name: string; mime_type: string; preview_url?: string };
  await engine.mutate('addAttachment', {
    attachment_id: uuidv7(),
    item_id: props.itemId,
    url: pick.url,
    name: pick.name,
    mime_type: pick.mime_type,
    ...(pick.preview_url ? { preview_url: pick.preview_url } : {}),
  });
  announce(t('attachments.added', { name: pick.name }));
}
</script>

<template>
  <div v-if="account && item && sources.length" class="sources" data-attachment-sources>
    <MbButton
      v-for="source in sources"
      :key="source.app.id"
      variant="secondary"
      @click="picking = source"
    >
      {{ t('attachments.fromApp', { source: source.label }) }}
    </MbButton>
    <MbDialog
      v-model:open="open"
      :title="picking ? t('attachments.fromApp', { source: picking.label }) : ''"
      :close-label="t('apps.actions.close')"
    >
      <AppFrame
        v-if="picking"
        :key="picking.app.id"
        kind="attachment_source"
        :app="picking.app"
        :url="picking.url"
        :allow-same-origin="picking.sameOrigin"
        :item="item"
        :actor-id="account.account.actorId"
        @close="picked"
      />
    </MbDialog>
  </div>
</template>

<style scoped>
.sources {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}
</style>
