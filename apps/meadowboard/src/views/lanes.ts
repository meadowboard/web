import type { Field } from '../connection/config.ts';
import type { I18n } from '../i18n/index.ts';
import type { Actor, Item } from '../workspace/index.ts';
import type { Lane } from './saved-views.ts';

/** The key of the group for items without an assignee, priority or field value. */
export const NO_LANE = '';

const isField = (by: Lane) => by.startsWith('field:');

/** An item's value of the custom field a lane groups by, as option or actor ids. */
function fieldValues(item: Item, by: Lane): string[] {
  const key = by.slice('field:'.length);
  const value = (item.custom_fields as Record<string, Record<string, unknown>> | undefined)
    ?.workspace?.[key];
  const values = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
  return values.filter((v): v is string => typeof v === 'string');
}

/**
 * The groups an item belongs to: its assignee, priority or field value, or none. An item with
 * several options of a multiple choice field is in the group of each.
 */
export function lanesOf(item: Item, by: Lane): string[] {
  if (by === 'assignee') return [item.assignee_actor_id ?? NO_LANE];
  if (by === 'priority') return [item.priority ? String(item.priority) : NO_LANE];
  const values = fieldValues(item, by);
  return values.length > 0 ? values : [NO_LANE];
}

/** The item's first group; for a multiple choice field, its first option. */
export const laneOf = (item: Item, by: Lane): string => lanesOf(item, by)[0]!;

/** A group's name: the person, the priority, the option, or the "none" wording. */
export function laneName(
  t: I18n['t'],
  by: Lane,
  key: string,
  actorById: ReadonlyMap<string, Pick<Actor, 'display_name'>>,
  field?: Field,
): string {
  if (isField(by)) {
    if (key === NO_LANE) return t('items.group.noField', { field: field?.name ?? '' });
    if (field?.type === 'actor')
      return actorById.get(key)?.display_name ?? t('board.lanes.unknownAssignee');
    return field?.options.find((o) => o.id === key)?.name ?? t('items.group.unknownOption');
  }
  if (by === 'assignee') {
    if (key === NO_LANE) return t('board.lanes.unassigned');
    return actorById.get(key)?.display_name ?? t('board.lanes.unknownAssignee');
  }
  return key === NO_LANE ? t('board.lanes.noPriority') : t('items.priority', { priority: key });
}

/**
 * The groups that hold the given items, in order: people by name, priorities from Urgent to
 * Low, or a field's options in their order, then the group for items without one.
 */
export function laneKeys(
  items: readonly Item[],
  by: Lane,
  name: (key: string) => string,
  collator: Intl.Collator,
  field?: Field,
): string[] {
  const keys = [...new Set(items.flatMap((item) => lanesOf(item, by)))];
  const optionOrder = new Map(field?.options.map((o, index) => [o.id, index]) ?? []);
  const byName = by === 'assignee' || field?.type === 'actor';
  const sorted = keys
    .filter((key) => key !== NO_LANE)
    .toSorted((a, b) =>
      byName
        ? collator.compare(name(a), name(b))
        : isField(by)
          ? (optionOrder.get(a) ?? Infinity) - (optionOrder.get(b) ?? Infinity)
          : Number(a) - Number(b),
    );
  if (keys.includes(NO_LANE)) sorted.push(NO_LANE);
  return sorted;
}

/**
 * The field value after moving an item from the group `from` to the group `to`: the new option
 * or actor, or for a multiple choice the item's options with `from` swapped for `to`. Null
 * clears it.
 */
export function movedFieldValue(
  field: Field,
  current: unknown,
  from: string,
  to: string,
): string | string[] | null {
  if (field.type !== 'multi_select') return to || null;
  const chosen = new Set(Array.isArray(current) ? (current as string[]) : []);
  chosen.delete(from);
  if (to) chosen.add(to);
  const ordered = field.options.map((o) => o.id).filter((id) => chosen.has(id));
  return ordered.length > 0 ? ordered : null;
}
