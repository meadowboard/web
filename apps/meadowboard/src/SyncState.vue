<script setup lang="ts">
import { announce, dismissToast, MbButton, toast } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useAccount } from './connection/account.ts';
import { useI18n } from './i18n/index.ts';
import { useOnline } from './online.ts';
import { useSyncStatus } from './sync-status.ts';
import { usePendingCount } from './workspace/index.ts';
import { useMemoryOnly } from './workspace/storage-mode.ts';

const { t } = useI18n();
const online = useOnline();
const pending = usePendingCount();
const memoryOnly = useMemoryOnly();
const signedIn = useAccount() !== undefined;
const sync = useSyncStatus();
// Without a connection the browser knows why nothing syncs; only an online failure is news.
const failing = computed(() => online.value && sync.failing.value);

const text = computed(() => {
  if (!online.value) return t('app.sync.offline', { count: pending.value });
  if (failing.value) return t('app.sync.failing', { count: pending.value });
  if (pending.value > 0) return t('app.sync.pending', { count: pending.value });
  if (memoryOnly.value) return t(signedIn ? 'app.sync.onlineOnly' : 'app.sync.notKept');
  return '';
});

// Said once per load: without storage there is nowhere to remember it was said.
onMounted(() => {
  if (memoryOnly.value)
    toast(t(signedIn ? 'app.sync.onlineOnlyExplained' : 'app.sync.notKeptExplained'), {
      kind: 'info',
    });
});
// Announce only the change of connection; the count is visible but not read out on every edit.
watch(online, (now) => announce(t(now ? 'app.sync.backOnline' : 'app.sync.wentOffline')));
/** After this long failing while online, a toast that stays says so too. */
const PERSISTENT_AFTER_MS = 60_000;
let persistentTimer: ReturnType<typeof setTimeout> | undefined;
let persistentToast: number | undefined;

function clearPersistent() {
  if (persistentTimer !== undefined) clearTimeout(persistentTimer);
  persistentTimer = undefined;
  if (persistentToast !== undefined) dismissToast(persistentToast);
  persistentToast = undefined;
}

watch(failing, (now, before) => {
  clearPersistent();
  if (now) {
    announce(t('app.sync.failingAnnounce'));
    persistentTimer = setTimeout(() => {
      persistentTimer = undefined;
      persistentToast = toast(t('app.sync.stillFailing', { count: pending.value }), {
        kind: 'error',
        action: { label: t('app.sync.retry'), run: () => sync.retry() },
      });
    }, PERSISTENT_AFTER_MS);
  } else if (before && online.value) announce(t('app.sync.backOnline'));
});
onBeforeUnmount(clearPersistent);
</script>

<template>
  <p v-if="text" class="sync-state" :class="{ offline: !online || memoryOnly, failing }">
    <span class="dot" aria-hidden="true"></span>
    <span>{{ text }}</span>
    <MbButton
      v-if="failing"
      variant="quiet"
      size="sm"
      class="retry"
      :aria-disabled="sync.connecting.value ? 'true' : undefined"
      @click="sync.retry()"
      >{{ t('app.sync.retry') }}</MbButton
    >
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

.failing {
  color: var(--mb-color-danger);
}

.failing .dot {
  background-color: var(--mb-color-danger);
}

.retry {
  margin-inline-start: calc(-1 * var(--mb-space-1));
}

.offline .dot {
  background-color: transparent;
  box-shadow: inset 0 0 0 2px var(--mb-color-text-muted);
}
</style>
