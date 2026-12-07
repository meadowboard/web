<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import AppDeclarative from '../app-ui/AppDeclarative.vue';
import AppFrame from '../app-ui/AppFrame.vue';
import { loadMutationPolicies } from '../app-ui/bridge.ts';
import { useAccount } from '../connection/account.ts';
import { appName, listApps, type InstalledApp } from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from './SettingsLayout.vue';

/** An installed app's own settings page. */
const props = defineProps<{ appId: string }>();
const i18n = useI18n();
const { t } = i18n;
const account = useAccount();

const apps = ref<InstalledApp[]>();
const loadFailed = ref(false);
const app = computed(() => apps.value?.find((a) => a.id === props.appId));
/** The settings page, as a frame or as declarative UI the server renders. */
const page = computed(() => {
  const slot = app.value?.ui?.settings_page;
  return slot?.mode === 'declarative' || slot?.url ? slot : undefined;
});
usePageTitle(() =>
  app.value ? t('apps.settings.heading', { name: appName(app.value) }) : t('apps.heading'),
);

onMounted(async () => {
  if (!account) return;
  const [next] = await Promise.all([listApps(fetch, i18n.locale.value), loadMutationPolicies()]);
  loadFailed.value = next === undefined;
  apps.value = next ?? [];
});
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <p class="back">
      <RouterLink :to="{ name: 'apps' }">{{ t('apps.settings.back') }}</RouterLink>
    </p>
    <h1 tabindex="-1">
      <template v-if="app">{{ t('apps.settings.heading', { name: appName(app) }) }}</template>
      <template v-else>{{ t('apps.heading') }}</template>
    </h1>
    <p v-if="!account" class="hint">{{ t('apps.noServer') }}</p>
    <p v-else-if="loadFailed" class="problem">{{ t('apps.loadFailed') }}</p>
    <p v-else-if="apps && !app" class="hint">{{ t('apps.settings.missing') }}</p>
    <p v-else-if="app && !page" class="hint">{{ t('apps.settings.none') }}</p>
    <AppDeclarative
      v-if="account && app && page?.mode === 'declarative'"
      kind="settings_page"
      :app="app"
    />
    <AppFrame
      v-else-if="account && app && page"
      kind="settings_page"
      :app="app"
      :url="page.url!"
      :allow-same-origin="page.allow_same_origin"
      :actor-id="account.account.actorId"
    />
  </SettingsLayout>
</template>

<style scoped>
.back {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.hint {
  color: var(--mb-color-text-muted);
}

.problem {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-4);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}
</style>
