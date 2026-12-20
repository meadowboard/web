import type { OptimisticEffect } from '../engine.ts';
import { deleteRecord, getRecord, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the saved-view mutations, each exactly as its mutation spec
 * describes under "Optimistic client effect". Effects never change `version`.
 */

const VIEW_FIELDS = [
  'name',
  'description',
  'shared',
  'layout',
  'filter',
  'group_by',
  'sub_group_by',
  'order_by',
  'properties',
] as const;

const DEFAULT_PROPERTIES = ['key', 'status', 'priority', 'assignee'];

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

// An order's direction defaults to ascending, as the server stores it.
const order = (value: unknown) =>
  value && typeof value === 'object' ? { direction: 'asc', ...value } : value;

function normalized(name: string, value: unknown): unknown {
  if (name === 'name' || name === 'description') return trimmed(value);
  if (name === 'order_by') return order(value);
  return value;
}

export const viewEffects: Record<string, OptimisticEffect> = {
  // Inserts the view with the defaults of createView for every field not given.
  createView(view, args, { actorId, mutation }) {
    const id = String(args.view_id);
    if (getRecord(view, 'view', id)) return;
    const scope = (args.scope ?? {}) as Record<string, unknown>;
    putRecord(view, 'view', {
      id,
      name: trimmed(args.name),
      description: trimmed(args.description ?? ''),
      scope: { kind: scope.kind, id: scope.id ?? null },
      owner_actor_id: actorId ?? null,
      shared: args.shared ?? false,
      layout: args.layout ?? 'list',
      filter: args.filter ?? { all: [] },
      group_by: args.group_by ?? null,
      sub_group_by: args.sub_group_by ?? null,
      order_by: order(args.order_by ?? { field: 'rank' }),
      properties: args.properties ?? DEFAULT_PROPERTIES,
      version: 1,
      created_at: mutation.issued_at,
      updated_at: mutation.issued_at,
    });
  },

  updateView(view, args) {
    const saved = getRecord(view, 'view', String(args.view_id));
    if (!saved) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = {};
    for (const name of VIEW_FIELDS) {
      if (name in fields) change[name] = normalized(name, fields[name]);
    }
    putRecord(view, 'view', { ...saved, ...change });
  },

  deleteView(view, args) {
    deleteRecord(view, 'view', String(args.view_id));
  },
};
