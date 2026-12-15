<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { watch } from 'vue';
import { useI18n } from './i18n/index.ts';
import { useServiceWorker } from './pwa.ts';

/**
 * A quiet line at the foot of the sidebar (in the top bar on phones) once a new version is
 * waiting. It never interrupts: the new version loads when the person chooses Reload.
 */
const { t } = useI18n();
const { offlineReady, updateAvailable, update } = useServiceWorker();

watch(offlineReady, (ready) => {
  if (ready) announce(t('app.offline.ready'));
});
watch(
  updateAvailable,
  (available) => {
    if (available) announce(t('app.update.available'));
  },
  { immediate: true },
);
</script>

<template>
  <p v-if="updateAvailable" class="update-line">
    <span class="dot" aria-hidden="true"></span>
    <span>{{ t('app.update.ready') }}</span>
    <MbButton variant="quiet" size="sm" :aria-label="t('app.update.reload')" @click="update">{{
      t('app.update.reloadShort')
    }}</MbButton>
  </p>
</template>

<style scoped>
.update-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.dot {
  flex: none;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
  background-color: var(--mb-color-accent);
}

@media (forced-colors: active) {
  .dot {
    background-color: CanvasText;
  }
}
</style>
