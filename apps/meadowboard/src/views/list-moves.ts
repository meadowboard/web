import type { Item } from '../workspace/index.ts';

/** A one-step reorder inside a group of the list. */
export type MoveStep = 'up' | 'down' | 'top' | 'bottom';

/** Where a move puts an item: directly after `after` (an item of the same group), or first. */
export interface ItemMove {
  item: Item;
  /** The status of the group it goes to (its own, unless dropped in another group). */
  statusId: string;
  /**
   * In a list grouped by cycle, the cycle of the group it goes to (null for "No cycle").
   * Undefined in a list grouped by status.
   */
  cycleId?: string | null;
  /**
   * In a list grouped by assignee or priority, the value of the group it goes to: an actor id
   * or a priority, or '' for none. Undefined otherwise.
   */
  lane?: string;
  /**
   * The value of the lane section it comes from. An item with several options of a multiple
   * choice field is listed in several sections, so this says which one it leaves.
   */
  fromLane?: string;
  /** The item it goes after, or null for the top of the group. */
  after: Item | null;
}

/**
 * Where `step` takes `item` within `group` (the group's items in manual order), or undefined
 * when it can't go further. Placing an item directly after another item of the same group, or
 * first in the project, keeps it in the same place relative to the group whatever lies between
 * them in other groups, so the anchor is always a group member or null.
 */
export function stepMove(group: readonly Item[], item: Item, step: MoveStep): ItemMove | undefined {
  const index = group.findIndex((other) => other.id === item.id);
  if (index < 0) return undefined;
  const last = group.length - 1;
  if ((step === 'up' || step === 'top') && index === 0) return undefined;
  if ((step === 'down' || step === 'bottom') && index === last) return undefined;
  const after =
    step === 'top'
      ? null
      : step === 'up'
        ? (group[index - 2] ?? null)
        : step === 'down'
          ? group[index + 1]!
          : group[last]!;
  return { item, statusId: item.status_id, after };
}
