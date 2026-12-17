import type { OptimisticEffect } from '../engine.ts';
import { getRecord, listRecords, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the inbox and review mutations, each exactly as its mutation spec
 * describes under "Optimistic client effect". `approveProposal` also applies the proposed
 * mutation's own effect, so it takes the other effects to find it.
 */
export function inboxEffects(
  effects: Record<string, OptimisticEffect> = {},
): Record<string, OptimisticEffect> {
  return {
    // Sets `read_at` on the matching local notifications: by id, or all up to a time.
    markNotificationsRead(view, args, { mutation }) {
      const ids = Array.isArray(args.notification_ids) ? new Set(args.notification_ids) : null;
      const upTo = typeof args.up_to === 'string' ? Date.parse(args.up_to) : NaN;
      for (const notification of listRecords(view, 'notification')) {
        if (notification.read_at) continue;
        const matches = ids
          ? ids.has(notification.id)
          : !Number.isNaN(upTo) && Date.parse(String(notification.created_at)) <= upTo;
        if (matches)
          putRecord(view, 'notification', { ...notification, read_at: mutation.issued_at });
      }
    },

    // Clears `read_at` on the matching local notifications.
    markNotificationsUnread(view, args) {
      const ids = new Set(Array.isArray(args.notification_ids) ? args.notification_ids : []);
      for (const notification of listRecords(view, 'notification')) {
        if (notification.read_at && ids.has(notification.id))
          putRecord(view, 'notification', { ...notification, read_at: null });
      }
    },

    // Sets `archived_at` on the matching local notifications, to when the mutation was issued.
    archiveNotifications(view, args, { mutation }) {
      const ids = new Set(Array.isArray(args.notification_ids) ? args.notification_ids : []);
      for (const notification of listRecords(view, 'notification')) {
        if (!notification.archived_at && ids.has(notification.id))
          putRecord(view, 'notification', { ...notification, archived_at: mutation.issued_at });
      }
    },

    // Clears `archived_at` on the matching local notifications.
    unarchiveNotifications(view, args) {
      const ids = new Set(Array.isArray(args.notification_ids) ? args.notification_ids : []);
      for (const notification of listRecords(view, 'notification')) {
        if (notification.archived_at && ids.has(notification.id))
          putRecord(view, 'notification', { ...notification, archived_at: null });
      }
    },

    // Sets `snoozed_until` and clears `read_at`, so the notifications come back unread.
    snoozeNotifications(view, args) {
      const ids = new Set(Array.isArray(args.notification_ids) ? args.notification_ids : []);
      const until = typeof args.until === 'string' ? args.until : undefined;
      if (!until) return;
      for (const notification of listRecords(view, 'notification')) {
        if (ids.has(notification.id))
          putRecord(view, 'notification', { ...notification, snoozed_until: until, read_at: null });
      }
    },

    // Clears `snoozed_until` on the matching local notifications.
    unsnoozeNotifications(view, args) {
      const ids = new Set(Array.isArray(args.notification_ids) ? args.notification_ids : []);
      for (const notification of listRecords(view, 'notification')) {
        if (notification.snoozed_until && ids.has(notification.id))
          putRecord(view, 'notification', { ...notification, snoozed_until: null });
      }
    },

    approveProposal(view, args, context) {
      const proposal = getRecord(view, 'proposal', String(args.proposal_id));
      if (!proposal || proposal.status !== 'open') return;
      putRecord(view, 'proposal', {
        ...proposal,
        status: 'approved',
        reviewed_by_actor_id: context.actorId ?? null,
        reviewed_at: context.mutation.issued_at,
      });
      const proposed = proposal.mutation as { name?: string; args?: Record<string, unknown> };
      // With edited args the reviewer's version is applied instead of the proposed one.
      const edited =
        args.args && typeof args.args === 'object' && !Array.isArray(args.args)
          ? (args.args as Record<string, unknown>)
          : undefined;
      const applied = edited ?? proposed?.args;
      if (proposed?.name && applied) effects[proposed.name]?.(view, applied, context);
    },

    rejectProposal(view, args, { actorId, mutation }) {
      const proposal = getRecord(view, 'proposal', String(args.proposal_id));
      if (!proposal || proposal.status !== 'open') return;
      putRecord(view, 'proposal', {
        ...proposal,
        status: 'rejected',
        reviewed_by_actor_id: actorId ?? null,
        reviewed_at: mutation.issued_at,
      });
    },

    reopenProposal(view, args, { actorId }) {
      const proposal = getRecord(view, 'proposal', String(args.proposal_id));
      if (!proposal || proposal.status !== 'rejected') return;
      if (proposal.reviewed_by_actor_id !== (actorId ?? null)) return;
      putRecord(view, 'proposal', {
        ...proposal,
        status: 'open',
        reviewed_by_actor_id: null,
        reviewed_at: null,
      });
    },
  };
}
