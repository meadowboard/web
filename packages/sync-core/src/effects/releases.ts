import type { OptimisticEffect } from '../engine.ts';
import { deleteRecord, getRecord, listRecords, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the release mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 */

const RELEASE_FIELDS = ['name', 'description_md', 'starts_on', 'target_on'] as const;
const FINISHED = new Set(['done', 'cancelled']);

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

export const releaseEffects: Record<string, OptimisticEffect> = {
  createRelease(view, args) {
    const id = String(args.release_id);
    if (getRecord(view, 'release', id)) return;
    putRecord(view, 'release', {
      id,
      project_id: args.project_id,
      name: trimmed(args.name),
      description_md: args.description_md ?? '',
      starts_on: args.starts_on ?? null,
      target_on: args.target_on ?? null,
      released_at: null,
      version: 1,
    });
  },

  updateRelease(view, args) {
    const release = getRecord(view, 'release', String(args.release_id));
    if (!release) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = {};
    for (const name of RELEASE_FIELDS) {
      if (name in fields) change[name] = name === 'name' ? trimmed(fields[name]) : fields[name];
    }
    putRecord(view, 'release', { ...release, ...change });
  },

  // Marks the release released now and, if asked, moves its unfinished items.
  shipRelease(view, args, { mutation }) {
    const id = String(args.release_id);
    const release = getRecord(view, 'release', id);
    if (!release) return;
    putRecord(view, 'release', { ...release, released_at: mutation.issued_at });
    if (!('move_unfinished_to' in args)) return;
    const target = args.move_unfinished_to ?? null;
    for (const item of listRecords(view, 'item')) {
      if (item.release_id !== id) continue;
      const category = getRecord(view, 'status', String(item.status_id))?.category;
      if (typeof category === 'string' && FINISHED.has(category)) continue;
      putRecord(view, 'item', { ...item, release_id: target });
    }
  },

  reopenRelease(view, args) {
    const release = getRecord(view, 'release', String(args.release_id));
    if (!release) return;
    putRecord(view, 'release', { ...release, released_at: null });
  },

  // Clears the release on every local item in it without changing their version.
  deleteRelease(view, args) {
    const id = String(args.release_id);
    if (!deleteRecord(view, 'release', id)) return;
    for (const item of listRecords(view, 'item')) {
      if (item.release_id === id) putRecord(view, 'item', { ...item, release_id: null });
    }
  },
};
