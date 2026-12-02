<script setup lang="ts">
import { MbLiveRegion } from '@meadowboard/ui';
import { useI18n } from './i18n/index.ts';
import UpdatePrompt from './UpdatePrompt.vue';

const { t } = useI18n();
</script>

<template>
  <a class="skip-link" href="#main">{{ t('app.skipToMain') }}</a>
  <UpdatePrompt />
  <header class="app-header">
    <span class="app-name" translate="no">Meadowboard</span>
  </header>
  <main id="main" class="app-main" tabindex="-1">
    <h1>{{ t('app.home.heading') }}</h1>
    <p>{{ t('app.home.empty') }}</p>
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
  align-items: center;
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

.app-main h1 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-xl);
}

.app-main p {
  margin-block: 0;
  color: var(--mb-color-text-muted);
}
</style>
