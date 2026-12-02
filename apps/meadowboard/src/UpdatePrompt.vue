<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { watch } from 'vue';
import { useI18n } from './i18n/index.ts';
import { useServiceWorker } from './pwa.ts';

const { t } = useI18n();
const { offlineReady, updateAvailable, update } = useServiceWorker();

watch(offlineReady, (ready) => {
  if (ready) announce(t('app.offline.ready'));
});
</script>

<template>
  <section
    v-if="updateAvailable"
    class="update-prompt"
    role="region"
    :aria-label="t('app.update.label')"
  >
    <p class="update-prompt__text">{{ t('app.update.available') }}</p>
    <MbButton @click="update">{{ t('app.update.reload') }}</MbButton>
  </section>
</template>

<style scoped>
.update-prompt {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-3);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-4);
  border-block-end: 1px solid var(--mb-color-border);
  background-color: var(--mb-color-surface);
}

.update-prompt__text {
  margin: 0;
}
</style>
