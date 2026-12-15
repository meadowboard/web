import { reactive, shallowRef, watch, type ShallowRef } from 'vue';
import { readTimeline, type TimelineEvent } from '../connection/timeline.ts';

/** An item's timeline as the page has read it so far, newest first. */
export interface ItemTimeline {
  events: TimelineEvent[];
  cursor: string | null;
  state: 'loading' | 'ready' | 'failed';
  loadingMore: boolean;
  loadMore(): Promise<void>;
}

interface Entry {
  timeline: ItemTimeline;
  users: number;
  /** The item version the first page was last read for; NEVER before the first read. */
  version: unknown;
}

const NEVER = Symbol('never read');

/**
 * One timeline per item, shared by everything on the page that reads it (the activity, the
 * signatures on properties), so the page asks the server once.
 */
const shared = new Map<string, Entry>();

function create(itemId: string): ItemTimeline {
  const timeline: ItemTimeline = reactive({
    events: [],
    cursor: null,
    state: 'loading',
    loadingMore: false,
    async loadMore() {
      if (!timeline.cursor || timeline.loadingMore) return;
      timeline.loadingMore = true;
      const page = await readTimeline(itemId, timeline.cursor);
      timeline.loadingMore = false;
      if (!page) return;
      const seen = new Set(timeline.events.map((e) => e.id));
      timeline.events = [...timeline.events, ...page.events.filter((e) => !seen.has(e.id))];
      timeline.cursor = page.next_cursor;
    },
  });
  return timeline;
}

async function refresh(itemId: string, version: unknown) {
  const entry = shared.get(itemId);
  if (!entry || entry.version === version) return;
  entry.version = version;
  const page = await readTimeline(itemId);
  if (shared.get(itemId) !== entry) return;
  const { timeline } = entry;
  if (!page) {
    if (timeline.events.length === 0) timeline.state = 'failed';
    return;
  }
  timeline.events = page.events;
  timeline.cursor = page.next_cursor;
  timeline.state = 'ready';
}

/**
 * The timeline of the item `itemId` names, read when the page opens and again when a change to
 * the item reaches the server (its `version` changes). Undefined while there is no item.
 */
export function useItemTimeline(
  itemId: () => string | undefined,
  version: () => unknown,
): Readonly<ShallowRef<ItemTimeline | undefined>> {
  const current = shallowRef<ItemTimeline>();
  watch(
    itemId,
    (id, _old, onCleanup) => {
      if (!id) {
        current.value = undefined;
        return;
      }
      let entry = shared.get(id);
      if (!entry) {
        entry = { timeline: create(id), users: 0, version: NEVER };
        shared.set(id, entry);
      }
      entry.users += 1;
      current.value = entry.timeline;
      onCleanup(() => {
        const left = shared.get(id);
        if (left && --left.users === 0) shared.delete(id);
      });
    },
    { immediate: true },
  );
  watch(
    () => [itemId(), version()] as const,
    ([id, v]) => {
      if (id) void refresh(id, v);
    },
    { immediate: true },
  );
  return current;
}
