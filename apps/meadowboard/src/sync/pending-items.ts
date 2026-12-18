import type { Mutation } from '@meadowboard/sync-core';
import { computed, onScopeDispose, ref, watch, type ComputedRef } from 'vue';
import { useOnline } from '../online.ts';
import { usePendingMutations } from '../workspace/index.ts';

/** Most confirmations arrive sooner, so a change shows no mark until it is this old. */
export const PENDING_MARK_DELAY_MS = 2000;

export interface PendingItems {
  /** The items to mark as waiting to sync. */
  ids: Set<string>;
  /** How long until the next change on an unmarked item is old enough to mark it. */
  nextInMs?: number;
}

/**
 * The items with a change the server has not confirmed: once the change is older than
 * {@link PENDING_MARK_DELAY_MS}, or at once while offline.
 */
export function pendingItems(
  mutations: readonly Mutation[],
  now: number,
  online: boolean,
): PendingItems {
  const ids = new Set<string>();
  let nextInMs: number | undefined;
  for (const mutation of mutations) {
    const itemId = mutation.args.item_id;
    if (typeof itemId !== 'string' || ids.has(itemId)) continue;
    const wait = PENDING_MARK_DELAY_MS - (now - Date.parse(mutation.issued_at));
    // A change without a readable time is marked at once rather than never.
    if (!online || !(wait > 0)) ids.add(itemId);
    else nextInMs = Math.min(nextInMs ?? wait, wait);
  }
  return { ids, nextInMs };
}

/** The ids of the items that show the "Waiting to sync" mark, kept up to date as time passes. */
export function usePendingItems(): ComputedRef<ReadonlySet<string>> {
  const mutations = usePendingMutations();
  const online = useOnline();
  // The timer moves the clock when a change turns old enough; other updates read the time afresh.
  const clock = ref(Date.now());
  const state = computed(() =>
    pendingItems(mutations.value, Math.max(clock.value, Date.now()), online.value),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(
    () => state.value.nextInMs,
    (wait) => {
      clearTimeout(timer);
      if (wait !== undefined) timer = setTimeout(() => (clock.value = Date.now()), wait);
    },
    { immediate: true },
  );
  onScopeDispose(() => clearTimeout(timer));
  return computed(() => state.value.ids);
}
