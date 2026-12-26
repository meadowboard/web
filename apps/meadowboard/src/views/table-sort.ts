import { compareFieldValues, hasFieldValue } from '@meadowboard/sync-core';
import { isFieldProperty, type FieldProperty } from './saved-views.ts';
import {
  compareRank,
  type Cycle,
  type Item,
  type Release,
  type Status,
} from '../workspace/index.ts';

/** The table's sortable columns, in the order they appear. Labels are not sortable. */
export const TABLE_SORT_COLUMNS = [
  'id',
  'title',
  'status',
  'priority',
  'assignee',
  'cycle',
  'release',
  'start',
  'due',
  'estimate',
  'updated',
  'changed',
] as const;
/** A built-in column, or a custom field's column by its property (`field:<key>`). */
export type TableSortColumn = (typeof TABLE_SORT_COLUMNS)[number] | FieldProperty;

/** Custom field types the table sorts by; the others have no meaningful order. */
export const SORTABLE_FIELD_TYPES = new Set(['text', 'number', 'date', 'checkbox', 'url']);

export interface TableSort {
  column: TableSortColumn;
  descending: boolean;
}

/** `sort=due` ascending, `sort=-due` descending, as in the list; anything else is manual order. */
export function parseTableSort(value: string): TableSort | undefined {
  const descending = value.startsWith('-');
  const column = descending ? value.slice(1) : value;
  return TABLE_SORT_COLUMNS.includes(column as (typeof TABLE_SORT_COLUMNS)[number]) ||
    isFieldProperty(column)
    ? { column: column as TableSortColumn, descending }
    : undefined;
}

export function formatTableSort(sort: TableSort | undefined): string {
  return sort ? `${sort.descending ? '-' : ''}${sort.column}` : '';
}

/** A header click: ascending, then descending, then back to the manual order. */
export function nextTableSort(
  current: TableSort | undefined,
  column: TableSortColumn,
): TableSort | undefined {
  if (current?.column !== column) return { column, descending: false };
  return current.descending ? undefined : { column, descending: true };
}

export interface TableSortContext {
  collator: Intl.Collator;
  statusById: ReadonlyMap<string, Status>;
  cycleById: ReadonlyMap<string, Cycle>;
  releaseById: ReadonlyMap<string, Release>;
  actorName: (actorId: string) => string | undefined;
}

/** A value to compare, or undefined when the item has none (such items sort last). */
function key(
  column: (typeof TABLE_SORT_COLUMNS)[number],
  item: Item,
  context: TableSortContext,
): string | number | undefined {
  switch (column) {
    case 'id':
      return item.number ?? undefined;
    case 'title':
      return item.title;
    case 'status':
      return context.statusById.get(item.status_id)?.position;
    case 'priority':
      // Urgent (1) first; no priority (0) counts as missing.
      return item.priority ? item.priority : undefined;
    case 'assignee':
      return item.assignee_actor_id ? context.actorName(item.assignee_actor_id) : undefined;
    case 'cycle':
      return item.cycle_id ? context.cycleById.get(item.cycle_id)?.starts_on : undefined;
    case 'release': {
      const release = item.release_id ? context.releaseById.get(item.release_id) : undefined;
      // Releases with a target day first, in date order, then the rest by name.
      return release ? `${release.target_on ?? '9999-99-99'} ${release.name}` : undefined;
    }
    case 'start':
      return item.start_on ?? undefined;
    case 'due':
      return item.due_on ?? undefined;
    case 'estimate':
      return item.estimate ?? undefined;
    case 'updated':
      return item.updated_at ?? undefined;
    case 'changed':
      // An item never moved has been in its status since it was created.
      return item.status_changed_at ?? item.created_at ?? undefined;
  }
}

/**
 * Sorts items by a column. Items without a value come last in both directions, so they never
 * push the useful rows out of sight. Ties keep the manual order.
 */
export function sortItems(
  items: readonly Item[],
  sort: TableSort | undefined,
  context: TableSortContext,
): Item[] {
  if (!sort) return items.toSorted(compareRank);
  const direction = sort.descending ? -1 : 1;
  if (isFieldProperty(sort.column)) {
    // A custom field orders like a query does (specs/filters.md), ties in the manual order.
    const fieldKey = sort.column.slice('field:'.length);
    const valueOf = (item: Item) => item.custom_fields?.workspace?.[fieldKey];
    return items.toSorted((a, b) => {
      const va = valueOf(a);
      const vb = valueOf(b);
      const missing = Number(!hasFieldValue(va)) - Number(!hasFieldValue(vb));
      if (missing || !hasFieldValue(va)) return missing || compareRank(a, b);
      return direction * compareFieldValues(va, vb) || compareRank(a, b);
    });
  }
  const column = sort.column;
  const keyed = items.map((item) => ({ item, value: key(column, item, context) }));
  keyed.sort((a, b) => {
    if (a.value === undefined || b.value === undefined) {
      const missing = (a.value === undefined ? 1 : 0) - (b.value === undefined ? 1 : 0);
      return missing || compareRank(a.item, b.item);
    }
    const order =
      typeof a.value === 'number' && typeof b.value === 'number'
        ? a.value - b.value
        : sort.column === 'title' || sort.column === 'assignee'
          ? context.collator.compare(String(a.value), String(b.value))
          : String(a.value) < String(b.value)
            ? -1
            : String(a.value) > String(b.value)
              ? 1
              : 0;
    return direction * order || compareRank(a.item, b.item);
  });
  return keyed.map((entry) => entry.item);
}
