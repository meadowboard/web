import { computed } from 'vue';
import { type Item, type Status, useRecords } from '../workspace/index.ts';

export interface Progress {
  open: number;
  done: number;
}

/**
 * Counts open (not done or cancelled) and done items that are not archived, grouped by
 * `groupOf(item)`. Items it returns `undefined` for are left out.
 */
export function useProgress(groupOf: (item: Item) => string | null | undefined) {
  const items = useRecords<Item>('item');
  const statuses = useRecords<Status>('status');
  return computed(() => {
    const category = new Map(statuses.value.map((s) => [s.id, s.category]));
    const counts = new Map<string, Progress>();
    for (const item of items.value) {
      if (item.archived_at) continue;
      const group = groupOf(item);
      if (group == null) continue;
      const entry = counts.get(group) ?? { open: 0, done: 0 };
      const state = category.get(item.status_id);
      if (state === 'done') entry.done++;
      else if (state !== 'cancelled') entry.open++;
      counts.set(group, entry);
    }
    return counts;
  });
}
