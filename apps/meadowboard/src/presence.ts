import type { Presence } from '@meadowboard/sync-core';
import { computed, onScopeDispose, shallowRef, watch, type ComputedRef } from 'vue';

/**
 * Who else is looking at or editing an item (specs/sync/stream.md, Presence). Presence is
 * ephemeral: it travels only on the sync socket, expires unless refreshed, and is lost on
 * reconnect.
 */

type State = Presence['state'];
type Send = (itemId: string, state: State, field?: string) => void;

/** How often the user's own presence is refreshed; the server lets it expire after 30 seconds. */
export const REFRESH_MS = 15_000;
/** The server drops presence messages that come less than a second apart. */
export const MIN_GAP_MS = 1_000;
/** How often expired presence is swept away while some is shown. */
const SWEEP_MS = 5_000;

const others = shallowRef<ReadonlyMap<string, Presence>>(new Map());
let send: Send | undefined;
let now: () => number = () => Date.now();

// The user's own presence, sent at most once a second; the latest wins.
let mine: { itemId: string; state: State; field?: string } | undefined;
let lastSent = -Infinity;
let pending: ReturnType<typeof setTimeout> | undefined;
let sweeper: ReturnType<typeof setInterval> | undefined;

const keyOf = (p: Pick<Presence, 'item_id' | 'actor_id'>) => `${p.item_id} ${p.actor_id}`;

function flush() {
  pending = undefined;
  if (!mine || !send) return;
  lastSent = now();
  send(mine.itemId, mine.state, mine.field);
  // Once idle is sent there is nothing left to say.
  if (mine.state === 'idle') mine = undefined;
}

function setMine(next: typeof mine) {
  mine = next;
  if (pending !== undefined) return;
  const wait = lastSent + MIN_GAP_MS - now();
  if (wait <= 0) flush();
  else pending = setTimeout(flush, wait);
}

function sweep() {
  const t = now();
  const kept = [...others.value].filter(([, p]) => Date.parse(p.expires_at) > t);
  if (kept.length !== others.value.size) others.value = new Map(kept);
  if (kept.length === 0 && sweeper !== undefined) {
    clearInterval(sweeper);
    sweeper = undefined;
  }
}

/** How presence reaches the server: set once the sync stream exists. */
export function setPresenceSender(fn: Send | undefined): void {
  send = fn;
}

/** Takes in another viewer's presence from the sync stream. */
export function receivePresence(presence: Presence): void {
  const next = new Map(others.value);
  if (presence.state === 'idle') next.delete(keyOf(presence));
  else next.set(keyOf(presence), presence);
  others.value = next;
  sweeper ??= setInterval(sweep, SWEEP_MS);
}

/**
 * The sync stream came back online: presence from before is gone on both sides, so say again
 * where the user is. Going offline forgets everyone else's.
 */
export function presenceStatusChanged(online: boolean): void {
  if (!online) {
    if (others.value.size) others.value = new Map();
    return;
  }
  if (mine) setMine(mine);
}

/**
 * Shows the user as present on an item while the calling component is mounted and the page is
 * visible, editing `field` while one is given, and returns everyone else present there.
 */
export function useItemPresence(
  itemId: () => string,
  field: () => string | undefined,
  selfId: () => string | undefined,
): ComputedRef<Presence[]> {
  const announce = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const f = field();
    setMine({ itemId: itemId(), state: f ? 'editing' : 'viewing', ...(f ? { field: f } : {}) });
  };
  const leave = (id: string) => {
    // Only while this item is still the one the user is shown on.
    if (mine?.itemId === id) setMine({ itemId: id, state: 'idle' });
  };
  watch([itemId, field], (_, [previous]) => {
    if (previous !== undefined && previous !== itemId()) leave(previous);
    announce();
  });
  announce();
  const timer = setInterval(announce, REFRESH_MS);
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') leave(itemId());
    else announce();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  onScopeDispose(() => {
    clearInterval(timer);
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', onVisibility);
    leave(itemId());
  });

  return computed(() => {
    const id = itemId();
    const self = selfId();
    return [...others.value.values()]
      .filter((p) => p.item_id === id && p.actor_id !== self && Date.parse(p.expires_at) > now())
      .sort((a, b) => a.actor_id.localeCompare(b.actor_id));
  });
}

/** Forgets all presence and timers; for tests, with an optional clock. */
export function resetPresenceForTests(clock?: () => number): void {
  clearTimeout(pending);
  clearInterval(sweeper);
  pending = sweeper = undefined;
  others.value = new Map();
  mine = undefined;
  send = undefined;
  lastSent = -Infinity;
  now = clock ?? (() => Date.now());
}
