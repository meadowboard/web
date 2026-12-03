<script setup lang="ts">
import { MbLiveRegion } from '@meadowboard/ui';
import { nextTick, ref } from 'vue';
import { RouterLink, RouterView, useRouter } from 'vue-router';
import { useI18n } from './i18n/index.ts';
import CommandPalette from './CommandPalette.vue';
import SyncState from './SyncState.vue';
import UpdatePrompt from './UpdatePrompt.vue';

const { t } = useI18n();
const main = ref<HTMLElement>();

// After client-side navigation, move focus to the new page's heading so screen readers
// announce it and keyboard users start from the top of the new content.
useRouter().afterEach(async (to, from) => {
  // A query-only change (such as a filter) is not a new page; leave focus where it is.
  if (!from.matched.length || to.path === from.path) return;
  await nextTick();
  (main.value?.querySelector<HTMLElement>('h1') ?? main.value)?.focus();
});
</script>

<template>
  <a class="skip-link" href="#main">{{ t('app.skipToMain') }}</a>
  <UpdatePrompt />
  <header class="app-header">
    <span class="app-name" translate="no">Meadowboard</span>
    <nav :aria-label="t('nav.main')" class="app-nav">
      <ul>
        <li>
          <RouterLink :to="{ name: 'projects' }">{{ t('projects.heading') }}</RouterLink>
        </li>
        <li>
          <RouterLink :to="{ name: 'team' }">{{ t('team.heading') }}</RouterLink>
        </li>
        <li>
          <RouterLink :to="{ name: 'search' }">{{ t('search.heading') }}</RouterLink>
        </li>
      </ul>
    </nav>
    <CommandPalette />
    <SyncState />
  </header>
  <main id="main" ref="main" class="app-main" tabindex="-1">
    <RouterView />
  </main>
  <MbLiveRegion />
</template>

<style scoped>
.skip-link {
  position: absolute;
  inset-block-start: var(--mb-space-2);
  inset-inline-start: var(--mb-space-2);
  z-index: 1;
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-4);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-link);
  transform: translateY(-200%);
}

.skip-link:focus {
  transform: none;
}

.app-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-6);
  padding-block: var(--mb-space-3);
  padding-inline: var(--mb-space-4);
  border-block-end: 1px solid var(--mb-color-border);
  background-color: var(--mb-color-surface);
}

.app-name {
  font-weight: 600;
  font-size: var(--mb-font-size-lg);
}

.app-main {
  padding-block: var(--mb-space-4);
  padding-inline: var(--mb-space-4);
}

.app-nav ul {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.app-nav a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-3);
  border-block: 3px solid transparent;
  color: var(--mb-color-text);
  text-decoration: none;
}

.app-nav a:hover {
  text-decoration: underline;
}

/* The current section is marked by a bar, not by colour alone. */
.app-nav a.router-link-active {
  border-block-end-color: var(--mb-color-accent);
  font-weight: 600;
}

@media (forced-colors: active) {
  .app-nav a.router-link-active {
    border-block-end-color: Highlight;
  }
}

.app-main :deep(h1) {
  margin-block: 0 var(--mb-space-4);
  font-size: var(--mb-font-size-xl);
}
</style>
