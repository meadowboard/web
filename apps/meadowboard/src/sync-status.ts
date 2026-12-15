import type { StreamStatus } from '@meadowboard/sync-core';
import { computed, ref, type ComputedRef } from 'vue';

const status = ref<StreamStatus>('stopped');
/** Connection attempts that failed since the stream was last live. */
const failures = ref(0);
let retryStream: (() => void) | undefined;

/**
 * Records the sync stream's status, for the sync indicator. One dropped connection that comes
 * straight back is not a failure; a reconnect that fails too is, and so is a protocol error.
 */
export function reportSyncStatus(next: StreamStatus): void {
  status.value = next;
  if (next === 'online' || next === 'stopped') failures.value = 0;
  else if (next === 'offline') failures.value += 1;
  else if (next === 'failed') failures.value = Math.max(failures.value, 2);
}

/** Sets how the indicator's Retry reconnects at once, instead of waiting out the backoff. */
export function setSyncRetry(retry: (() => void) | undefined): void {
  retryStream = retry;
}

export interface SyncStatus {
  /** Whether syncing keeps failing although the device may be online. */
  readonly failing: ComputedRef<boolean>;
  /** Whether a reconnect is under way, so Retry has nothing to do. */
  readonly connecting: ComputedRef<boolean>;
  retry(): void;
}

export function useSyncStatus(): SyncStatus {
  return {
    failing: computed(() => failures.value >= 2 && status.value !== 'online'),
    connecting: computed(() => status.value === 'connecting'),
    retry() {
      if (status.value === 'offline' || status.value === 'failed') retryStream?.();
    },
  };
}
