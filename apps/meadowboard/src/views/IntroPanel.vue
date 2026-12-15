<script setup lang="ts">
import { MbIconButton } from '@meadowboard/ui';
import { ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';

/**
 * Three lines on what sets Meadowboard apart, shown on the Projects page until dismissed. It
 * never returns on this device once closed; there is no tour and no coach marks.
 */
const emit = defineEmits<{ dismissed: [] }>();
const { t } = useI18n();
const id = useId();

const STORAGE_KEY = 'meadowboard.introDismissed';

function readDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === 'yes';
  } catch {
    return false;
  }
}

const dismissed = ref(readDismissed());

function dismiss() {
  dismissed.value = true;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, 'yes');
  } catch {
    // Storage can be blocked; the panel stays closed until the page reloads.
  }
  emit('dismissed');
}
</script>

<template>
  <section v-if="!dismissed" class="intro" :aria-labelledby="`${id}-heading`">
    <h2 :id="`${id}-heading`">{{ t('intro.heading') }}</h2>
    <ul>
      <li>{{ t('intro.provenance') }}</li>
      <li>{{ t('intro.proposals') }}</li>
      <li>{{ t('intro.offline') }}</li>
    </ul>
    <MbIconButton
      icon="close"
      size="sm"
      class="close"
      :label="t('intro.dismiss')"
      @click="dismiss"
    />
  </section>
</template>

<style scoped>
.intro {
  position: relative;
  max-inline-size: 42rem;
  margin-block: var(--mb-space-2) var(--mb-space-6);
  padding: var(--mb-space-4) var(--mb-space-5);
  padding-inline-end: var(--mb-space-10);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-lg);
  background: var(--mb-color-raised);
}

h2 {
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-base);
}

ul {
  display: grid;
  gap: var(--mb-space-1);
  margin: 0;
  padding-inline-start: var(--mb-space-5);
  color: var(--mb-color-text-muted);
}

.intro :deep(.close) {
  position: absolute;
  inset-block-start: var(--mb-space-2);
  inset-inline-end: var(--mb-space-2);
}
</style>
