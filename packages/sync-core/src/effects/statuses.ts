import type { OptimisticEffect } from '../engine.ts';
import type { LocalRecord } from '../protocol.ts';
import { deleteRecord, getRecord, listRecords, putRecord, type Tables } from '../tables.ts';

/**
 * Optimistic effects of the status mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 *
 * Only the order of `position`s matters. Locally, a project's statuses are renumbered
 * 0, 1, 2, … after an insert or a move; the server's own positions replace them when the
 * change is confirmed.
 */

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

function projectStatuses(view: Tables, projectId: unknown): LocalRecord[] {
  return listRecords(view, 'status')
    .filter((s) => s.project_id === projectId)
    .toSorted((a, b) => Number(a.position) - Number(b.position));
}

/**
 * Puts `status` into its project's order after `afterId` (null: first, undefined: last),
 * then renumbers the project's statuses. Does nothing when the anchor is unknown, leaving
 * the position to the server.
 */
function place(view: Tables, status: LocalRecord, afterId: unknown): void {
  const others = projectStatuses(view, status.project_id).filter((s) => s.id !== status.id);
  let index = others.length;
  if (afterId === null) index = 0;
  else if (afterId !== undefined) {
    const anchor = others.findIndex((s) => s.id === afterId);
    if (anchor < 0) {
      putRecord(view, 'status', status);
      return;
    }
    index = anchor + 1;
  }
  const ordered = [...others.slice(0, index), status, ...others.slice(index)];
  ordered.forEach((s, position) => {
    if (s === status || s.position !== position) putRecord(view, 'status', { ...s, position });
  });
}

export const statusEffects: Record<string, OptimisticEffect> = {
  createStatus(view, args) {
    const id = String(args.status_id);
    if (getRecord(view, 'status', id)) return;
    place(
      view,
      {
        id,
        project_id: args.project_id,
        name_key: null,
        name: trimmed(args.name),
        category: args.category,
        position: 0,
        wip_limit: args.wip_limit ?? null,
        version: 1,
      },
      args.after_status_id,
    );
  },

  updateStatus(view, args) {
    const status = getRecord(view, 'status', String(args.status_id));
    if (!status) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const updated = { ...status };
    if ('name' in fields) updated.name = trimmed(fields.name);
    if ('category' in fields) updated.category = fields.category;
    if ('wip_limit' in fields) updated.wip_limit = fields.wip_limit ?? null;
    if ('after_status_id' in fields) place(view, updated, fields.after_status_id);
    else putRecord(view, 'status', updated);
  },

  // Moves the status's items to the replacement, then removes the status.
  deleteStatus(view, args) {
    const status = getRecord(view, 'status', String(args.status_id));
    if (!status) return;
    const replacement =
      typeof args.replacement_status_id === 'string'
        ? getRecord(view, 'status', args.replacement_status_id)
        : projectStatuses(view, status.project_id).find(
            (s) => s.id !== status.id && s.category === status.category,
          );
    // Without a replacement the server rejects the mutation; leave the view as it is.
    if (!replacement || replacement.id === status.id) return;
    for (const item of listRecords(view, 'item')) {
      if (item.status_id === status.id)
        putRecord(view, 'item', { ...item, status_id: replacement.id });
    }
    deleteRecord(view, 'status', status.id);
  },
};
