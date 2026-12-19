import type { Mutation, SyncEngine } from '@meadowboard/sync-core';
import { isToastShown } from '@meadowboard/ui';
import { computed, readonly, shallowRef, watch, type ComputedRef, type Ref } from 'vue';

/** The items whose last change the server refused, each with the id of the toast that says so. */
const rejected = shallowRef<ReadonlyMap<string, number>>(new Map());

/** The items whose row shows the refused-change bar (`data-rejected` in app.css). */
export function useRejectedItems(): Readonly<Ref<ReadonlyMap<string, number>>> {
  return readonly(rejected) as Readonly<Ref<ReadonlyMap<string, number>>>;
}

/** A refused change, for the sync state's details, with the toast that says so. */
export interface Refusal {
  mutation: Mutation;
  toastId: number;
}
/** The refused changes, newest first. */
const refusals = shallowRef<readonly Refusal[]>([]);
/** How many refused changes are remembered. */
const KEPT = 20;

/**
 * The refused changes the sync state lists: each while its toast shows and, for a change to an
 * item, until the next change to that item goes through.
 */
export function useRefusals(): ComputedRef<readonly Refusal[]> {
  return computed(() =>
    refusals.value.filter(({ mutation, toastId }) => {
      if (!isToastShown(toastId)) return false;
      const itemId = mutation.args.item_id;
      return typeof itemId !== 'string' || rejected.value.get(itemId) === toastId;
    }),
  );
}

/** Marks the items the refused mutations change, until their toast closes. */
export function markRejected(mutations: readonly Mutation[], toastId: number): void {
  refusals.value = [
    ...mutations.map((mutation) => ({ mutation, toastId })).reverse(),
    ...refusals.value,
  ].slice(0, KEPT);
  const next = new Map(rejected.value);
  for (const { args } of mutations) {
    if (typeof args.item_id === 'string') next.set(args.item_id, toastId);
  }
  rejected.value = next;
}

function unmark(keep: (itemId: string, toastId: number) => boolean) {
  const next = new Map([...rejected.value].filter(([itemId, toastId]) => keep(itemId, toastId)));
  if (next.size !== rejected.value.size) rejected.value = next;
}

/**
 * Clears an item's mark when the toast about it is closed, or when the next change to the item
 * made on this device goes through. Returns a function that stops.
 */
export function watchRejectedItems(engine: SyncEngine): () => void {
  const stopToasts = watch(
    () => [...rejected.value.values()].filter((id) => !isToastShown(id)),
    (closed) => {
      if (closed.length > 0) unmark((_, toastId) => !closed.includes(toastId));
    },
  );
  const stopEvents = engine.subscribe((change) => {
    if (change.type !== 'events') return;
    const confirmed = new Set(
      change.events
        .filter((event) => event.own && event.subject.kind === 'item')
        .map((event) => event.subject.id),
    );
    if (confirmed.size > 0) unmark((itemId) => !confirmed.has(itemId));
  });
  return () => {
    stopToasts();
    stopEvents();
  };
}

export function resetRejectedItemsForTests(): void {
  rejected.value = new Map();
  refusals.value = [];
}
