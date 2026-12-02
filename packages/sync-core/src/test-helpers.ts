import type { LocalRecord, Snapshot } from './protocol.ts';

/** A snapshot holding only the given items, for tests. */
export function itemSnapshot(items: LocalRecord[], seq: number): Snapshot {
  return {
    seq,
    projects: [],
    statuses: [],
    labels: [],
    cycles: [],
    items,
    item_links: [],
    comments: [],
    attachments: [],
    actors: [],
  };
}
