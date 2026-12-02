import type { OptimisticEffect } from '../engine.ts';
import type { LocalRecord } from '../protocol.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';

const UPDATABLE_FIELDS = ['title', 'body_md', 'priority', 'cycle_id', 'parent_item_id'] as const;

/** Applies `change` to the item named by `args.item_id` and increments its version. */
function updateItem(
  view: Tables,
  args: Record<string, unknown>,
  change: (item: LocalRecord) => Partial<LocalRecord>,
): void {
  const item = getRecord(view, 'item', String(args.item_id));
  // The item may be gone (deleted or access revoked); the server will reject the mutation.
  if (!item) return;
  const version = typeof item.version === 'number' ? item.version + 1 : item.version;
  putRecord(view, 'item', { ...item, ...change(item), version });
}

function labelsOf(item: LocalRecord): string[] {
  return Array.isArray(item.labels) ? (item.labels as string[]) : [];
}

/**
 * Optimistic effects for the item mutations whose effect is a field change,
 * exactly as described under "Optimistic client effect" in each mutation's spec.
 */
export const itemEffects: Record<string, OptimisticEffect> = {
  setStatus: (view, args) => updateItem(view, args, () => ({ status_id: args.status_id })),

  assign: (view, args) =>
    updateItem(view, args, () => ({ assignee_actor_id: args.assignee_actor_id })),

  updateItemFields: (view, args) =>
    updateItem(view, args, () => {
      const fields = (args.fields ?? {}) as Record<string, unknown>;
      const change: Partial<LocalRecord> = {};
      for (const name of UPDATABLE_FIELDS) {
        if (!(name in fields)) continue;
        const value = fields[name];
        change[name] = name === 'title' && typeof value === 'string' ? value.trim() : value;
      }
      return change;
    }),

  addLabel: (view, args) =>
    updateItem(view, args, (item) => {
      const labels = labelsOf(item);
      const id = String(args.label_id);
      return { labels: labels.includes(id) ? labels : [...labels, id] };
    }),

  removeLabel: (view, args) =>
    updateItem(view, args, (item) => ({
      labels: labelsOf(item).filter((id) => id !== String(args.label_id)),
    })),

  setConfidential: (view, args) =>
    updateItem(view, args, () => ({
      confidential: args.confidential,
      embargo_until: args.embargo_until,
    })),
};
