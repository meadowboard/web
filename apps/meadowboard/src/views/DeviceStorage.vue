<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { nextTick, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useMemoryOnly } from '../workspace/storage-mode.ts';

const { t, n } = useI18n();
const memoryOnly = useMemoryOnly();

/** Bytes this site stores on the device, when the browser says. */
const usage = ref<number>();
/** Whether the browser keeps the data even when space runs low; undefined when it can't say. */
const persisted = ref<boolean>();
const refused = ref(false);
const asking = ref(false);
const keptNote = useTemplateRef<HTMLElement>('keptNote');

const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;

onMounted(async () => {
  if (!storage || memoryOnly.value) return;
  try {
    const estimate = await storage.estimate?.();
    if (estimate?.usage !== undefined) usage.value = estimate.usage;
  } catch {
    // Some browsers refuse to estimate; the line is left out.
  }
  try {
    if (storage.persisted) persisted.value = await storage.persisted();
  } catch {
    // Unknown: the button is left out rather than offering something that can't work.
  }
});

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

/** A size in the largest unit that keeps it at 1 or more, as "4.2 MB" in the person's locale. */
function size(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return n(value, {
    style: 'unit',
    unit: UNITS[unit],
    unitDisplay: 'short',
    maximumFractionDigits: unit === 0 ? 0 : 1,
  });
}

async function keep() {
  if (!storage?.persist || asking.value) return;
  asking.value = true;
  refused.value = false;
  let granted = false;
  try {
    granted = await storage.persist();
  } catch {
    granted = false;
  }
  asking.value = false;
  persisted.value = granted;
  refused.value = !granted;
  announce(t(granted ? 'preferences.device.kept' : 'preferences.device.keepRefused'));
  // The button goes once the browser agrees; focus moves to the line that replaces it.
  if (granted) {
    await nextTick();
    keptNote.value?.focus();
  }
}
</script>

<template>
  <p v-if="memoryOnly" class="hint">{{ t('preferences.device.memoryOnly') }}</p>
  <template v-else>
    <p v-if="usage !== undefined" class="hint">
      {{ t('preferences.device.usage', { size: size(usage) }) }}
    </p>
    <p v-if="persisted" ref="keptNote" tabindex="-1" class="hint">
      {{ t('preferences.device.kept') }}
    </p>
    <template v-else-if="persisted === false">
      <p class="hint">{{ t('preferences.device.mayClear') }}</p>
      <p v-if="refused" class="hint refused">{{ t('preferences.device.keepRefused') }}</p>
      <MbButton variant="secondary" :busy="asking" @click="keep">{{
        t('preferences.device.keep')
      }}</MbButton>
    </template>
  </template>
</template>

<style scoped>
.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.refused {
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
  color: var(--mb-color-text);
}
</style>
