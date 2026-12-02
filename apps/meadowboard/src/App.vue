<script setup lang="ts">
import { useI18n } from './i18n/index.ts';

const { t } = useI18n();
</script>

<template>
  <a class="skip-link" href="#main">{{ t('app.skipToMain') }}</a>
  <header class="app-header">
    <span class="app-name" translate="no">Meadowboard</span>
  </header>
  <main id="main" class="app-main" tabindex="-1">
    <h1>{{ t('app.home.heading') }}</h1>
    <p>{{ t('app.home.empty') }}</p>
  </main>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

body {
  margin: 0;
}
</style>

<style scoped>
.skip-link {
  position: absolute;
  inset-block-start: 0.5rem;
  inset-inline-start: 0.5rem;
  padding-block: 0.5rem;
  padding-inline: 1rem;
  background: Canvas;
  color: LinkText;
  transform: translateY(-200%);
}

.skip-link:focus {
  transform: none;
}

.app-header {
  display: flex;
  align-items: center;
  padding-block: 0.75rem;
  padding-inline: 1rem;
  border-block-end: 1px solid CanvasText;
}

.app-name {
  font-weight: 600;
}

.app-main {
  padding-block: 1rem;
  padding-inline: 1rem;
}
</style>
