<script setup lang="ts">
import { announce, toast } from '@meadowboard/ui';
import { computed, onMounted, watch } from 'vue';
import { useAccount } from './connection/account.ts';
import { useI18n } from './i18n/index.ts';
import { useOnline } from './online.ts';
import { usePendingCount } from './workspace/index.ts';
import { useMemoryOnly } from './workspace/storage-mode.ts';

const { t } = useI18n();
const online = useOnline();
const pending = usePendingCount();
const memoryOnly = useMemoryOnly();
const signedIn = useAccount() !== undefined;

const text = computed(() => {
  if (!online.value) return t('app.sync.offline', { count: pending.value });
  if (pending.value > 0) return t('app.sync.pending', { count: pending.value });
  if (memoryOnly.value) return t(signedIn ? 'app.sync.onlineOnly' : 'app.sync.notKept');
  return '';
});

// Announce only the change of connection; the count is visible but not read out on every edit.
// Said once per load: without storage there is nowhere to remember it was said.
onMounted(() => {
  if (memoryOnly.value)
    toast(t(signedIn ? 'app.sync.onlineOnlyExplained' : 'app.sync.notKeptExplained'), {
      kind: 'info',
    });
});
watch(online, (now) => announce(t(now ? 'app.sync.backOnline' : 'app.sync.wentOffline')));
</script>

<template>
  <p v-if="text" class="sync-state" :class="{ offline: !online || memoryOnly }">
    <span class="dot" aria-hidden="true"></span>
    {{ text }}
  </p>
</template>

<style scoped>
.sync-state {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  margin-inline-start: auto;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.dot {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
  background-color: var(--mb-color-accent);
  flex: none;
}

.offline .dot {
  background-color: transparent;
  box-shadow: inset 0 0 0 2px var(--mb-color-text-muted);
}
</style>
