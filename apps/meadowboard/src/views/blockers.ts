import { computed } from 'vue';
import {
  type Item,
  type ItemLink,
  type Project,
  type Status,
  useRecords,
} from '../workspace/index.ts';

/**
 * For each item, the references (such as `WEB-3`) of the items that block it and are not
 * finished yet. A blocker in a done or cancelled status no longer blocks.
 */
export function useOpenBlockers() {
  const links = useRecords<ItemLink>('item_link');
  const items = useRecords<Item>('item');
  const projects = useRecords<Project>('project');
  const statuses = useRecords<Status>('status');
  const blockers = computed(() => {
    const itemById = new Map(items.value.map((i) => [i.id, i]));
    const keyById = new Map(projects.value.map((p) => [p.id, p.key]));
    const category = new Map(statuses.value.map((s) => [s.id, s.category]));
    const byItem = new Map<string, string[]>();
    for (const link of links.value) {
      if (link.kind !== 'blocks') continue;
      const blocker = itemById.get(link.from_item_id);
      if (!blocker || blocker.number == null) continue;
      const state = category.get(blocker.status_id);
      if (state === 'done' || state === 'cancelled') continue;
      const reference = `${keyById.get(blocker.project_id)}-${blocker.number}`;
      byItem.set(link.to_item_id, [...(byItem.get(link.to_item_id) ?? []), reference]);
    }
    for (const list of byItem.values()) list.sort();
    return byItem;
  });
  return (item: Item): string[] => blockers.value.get(item.id) ?? [];
}
