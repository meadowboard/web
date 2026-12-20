import type { OptimisticEffect } from '../engine.ts';
import { deleteRecord, getRecord, listRecords, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the cycle mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 */

const CYCLE_FIELDS = ['name', 'starts_on', 'ends_on', 'goal'] as const;

/** Text fields the server trims before saving. */
const TRIMMED = new Set<string>(['name', 'goal']);

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

export const cycleEffects: Record<string, OptimisticEffect> = {
  createCycle(view, args) {
    const id = String(args.cycle_id);
    if (getRecord(view, 'cycle', id)) return;
    putRecord(view, 'cycle', {
      id,
      project_id: args.project_id,
      name: trimmed(args.name),
      starts_on: args.starts_on,
      ends_on: args.ends_on,
      goal: trimmed(args.goal ?? ''),
      version: 1,
    });
  },

  updateCycle(view, args) {
    const cycle = getRecord(view, 'cycle', String(args.cycle_id));
    if (!cycle) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = {};
    for (const name of CYCLE_FIELDS) {
      if (name in fields) change[name] = TRIMMED.has(name) ? trimmed(fields[name]) : fields[name];
    }
    putRecord(view, 'cycle', { ...cycle, ...change });
  },

  // Clears the cycle on every local item in it without changing their version.
  deleteCycle(view, args) {
    const id = String(args.cycle_id);
    if (!deleteRecord(view, 'cycle', id)) return;
    for (const item of listRecords(view, 'item')) {
      if (item.cycle_id === id) putRecord(view, 'item', { ...item, cycle_id: null });
    }
  },
};
