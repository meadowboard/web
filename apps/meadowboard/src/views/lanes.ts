import type { I18n } from '../i18n/index.ts';
import type { Actor, Item } from '../workspace/index.ts';
import type { Lane } from './saved-views.ts';

/** The key of the group for items without an assignee or priority. */
export const NO_LANE = '';

/** The group of an item when split by assignee or priority: its value, or none. */
export function laneOf(item: Item, by: Lane): string {
  if (by === 'assignee') return item.assignee_actor_id ?? NO_LANE;
  return item.priority ? String(item.priority) : NO_LANE;
}

/** A group's name: the person, the priority, or the "none" wording. */
export function laneName(
  t: I18n['t'],
  by: Lane,
  key: string,
  actorById: ReadonlyMap<string, Pick<Actor, 'display_name'>>,
): string {
  if (by === 'assignee') {
    if (key === NO_LANE) return t('board.lanes.unassigned');
    return actorById.get(key)?.display_name ?? t('board.lanes.unknownAssignee');
  }
  return key === NO_LANE ? t('board.lanes.noPriority') : t('items.priority', { priority: key });
}

/**
 * The groups that hold the given items, in order: people by name, or priorities from Urgent to
 * Low, then the group for items without one.
 */
export function laneKeys(
  items: readonly Item[],
  by: Lane,
  name: (key: string) => string,
  collator: Intl.Collator,
): string[] {
  const keys = [...new Set(items.map((item) => laneOf(item, by)))];
  const sorted = keys
    .filter((key) => key !== NO_LANE)
    .toSorted((a, b) =>
      by === 'assignee' ? collator.compare(name(a), name(b)) : Number(a) - Number(b),
    );
  if (keys.includes(NO_LANE)) sorted.push(NO_LANE);
  return sorted;
}
