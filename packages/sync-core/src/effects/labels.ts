import type { OptimisticEffect } from '../engine.ts';
import { deleteRecord, getRecord, listRecords, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the label mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 */

const LABEL_FIELDS = ['name', 'color', 'description', 'parent_label_id'] as const;

/** Text fields the server trims before saving. */
const TRIMMED = new Set<string>(['name', 'description']);

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

export const labelEffects: Record<string, OptimisticEffect> = {
  createLabel(view, args) {
    const id = String(args.label_id);
    if (getRecord(view, 'label', id)) return;
    putRecord(view, 'label', {
      id,
      project_id: args.project_id,
      name: trimmed(args.name),
      color: args.color,
      description: trimmed(args.description ?? ''),
      parent_label_id: args.parent_label_id ?? null,
      version: 1,
    });
  },

  updateLabel(view, args) {
    const label = getRecord(view, 'label', String(args.label_id));
    if (!label) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = {};
    for (const name of LABEL_FIELDS) {
      if (name in fields) change[name] = TRIMMED.has(name) ? trimmed(fields[name]) : fields[name];
    }
    putRecord(view, 'label', { ...label, ...change });
  },

  // Removes the label from every local item without changing their version.
  deleteLabel(view, args) {
    const id = String(args.label_id);
    if (!deleteRecord(view, 'label', id)) return;
    for (const item of listRecords(view, 'item')) {
      if (Array.isArray(item.label_ids) && item.label_ids.includes(id)) {
        putRecord(view, 'item', {
          ...item,
          label_ids: item.label_ids.filter((labelId) => labelId !== id),
        });
      }
    }
  },
};
