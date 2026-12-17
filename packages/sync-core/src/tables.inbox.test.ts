import { describe, expect, it } from 'vite-plus/test';
import type { SyncEvent } from './protocol.ts';
import { applyEvent, getRecord, putRecord, type Tables } from './tables.ts';

const event = (
  partial: Partial<SyncEvent> & Pick<SyncEvent, 'seq' | 'type' | 'subject'>,
): SyncEvent => ({
  id: `e${partial.seq}`,
  schema_version: 1,
  workspace_id: 'w',
  occurred_at: '2026-12-04T18:00:00Z',
  actor: { id: 'a', kind: 'human' },
  payload: {},
  ...partial,
});

describe('applyEvent for notifications and proposals', () => {
  it('adds a notification and marks the listed ones read', () => {
    const tables: Tables = new Map();
    putRecord(tables, 'notification', { id: 'n1', reason: 'assigned', read_at: null });
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'notification.created',
        subject: { kind: 'notification', id: 'n2' },
        payload: { notification: { id: 'n2', reason: 'mentioned', read_at: null } },
      }),
    );
    expect(getRecord(tables, 'notification', 'n2')).toMatchObject({ reason: 'mentioned' });
    applyEvent(
      tables,
      event({
        seq: 2,
        type: 'notification.read',
        subject: { kind: 'notification', id: 'n1' },
        payload: { notification_ids: ['n1', 'n2', 'unknown'], read_at: '2026-12-04T18:01:00Z' },
      }),
    );
    expect(getRecord(tables, 'notification', 'n1')?.read_at).toBe('2026-12-04T18:01:00Z');
    expect(getRecord(tables, 'notification', 'n2')?.read_at).toBe('2026-12-04T18:01:00Z');
    expect(getRecord(tables, 'notification', 'unknown')).toBeUndefined();
    applyEvent(
      tables,
      event({
        seq: 3,
        type: 'notification.unread',
        subject: { kind: 'notification', id: 'n2' },
        payload: { notification_ids: ['n2'] },
      }),
    );
    expect(getRecord(tables, 'notification', 'n2')?.read_at).toBeNull();
    expect(getRecord(tables, 'notification', 'n1')?.read_at).toBe('2026-12-04T18:01:00Z');
    applyEvent(
      tables,
      event({
        seq: 4,
        type: 'notification.archived',
        subject: { kind: 'notification', id: 'n1' },
        payload: { notification_ids: ['n1'], archived_at: '2026-12-04T18:02:00Z' },
      }),
    );
    expect(getRecord(tables, 'notification', 'n1')?.archived_at).toBe('2026-12-04T18:02:00Z');
    applyEvent(
      tables,
      event({
        seq: 5,
        type: 'notification.unarchived',
        subject: { kind: 'notification', id: 'n1' },
        payload: { notification_ids: ['n1'] },
      }),
    );
    expect(getRecord(tables, 'notification', 'n1')?.archived_at).toBeNull();
    applyEvent(
      tables,
      event({
        seq: 6,
        type: 'notification.snoozed',
        subject: { kind: 'notification', id: 'n1' },
        payload: { notification_ids: ['n1'], snoozed_until: '2026-12-05T08:00:00Z' },
      }),
    );
    expect(getRecord(tables, 'notification', 'n1')).toMatchObject({
      snoozed_until: '2026-12-05T08:00:00Z',
      read_at: null,
    });
    applyEvent(
      tables,
      event({
        seq: 7,
        type: 'notification.unsnoozed',
        subject: { kind: 'notification', id: 'n1' },
        payload: { notification_ids: ['n1'] },
      }),
    );
    expect(getRecord(tables, 'notification', 'n1')?.snoozed_until).toBeNull();
  });

  it('adds a proposal and moves it through its statuses', () => {
    const tables: Tables = new Map();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'proposal.created',
        subject: { kind: 'proposal', id: 'pr1' },
        payload: { proposal: { id: 'pr1', item_id: 'i1', status: 'open' } },
      }),
    );
    expect(getRecord(tables, 'proposal', 'pr1')?.status).toBe('open');
    for (const [type, status] of [
      ['proposal.rejected', 'rejected'],
      ['proposal.conflict', 'conflict'],
      ['proposal.superseded', 'superseded'],
      ['proposal.approved', 'approved'],
    ]) {
      applyEvent(
        tables,
        event({
          seq: 2,
          type: type!,
          subject: { kind: 'proposal', id: 'pr1' },
          payload: { reviewed_by_actor_id: 'a9' },
        }),
      );
      expect(getRecord(tables, 'proposal', 'pr1')).toMatchObject({
        status,
        reviewed_by_actor_id: 'a9',
        reviewed_at: '2026-12-04T18:00:00Z',
      });
    }
  });

  it('proposal.reopened puts a rejected proposal back in review', () => {
    const tables: Tables = new Map();
    putRecord(tables, 'proposal', {
      id: 'pr1',
      status: 'rejected',
      reviewed_by_actor_id: 'a9',
      reviewed_at: '2026-12-04T17:00:00Z',
    });
    applyEvent(
      tables,
      event({
        seq: 3,
        type: 'proposal.reopened',
        subject: { kind: 'proposal', id: 'pr1' },
        payload: { reopened_by_actor_id: 'a9' },
      }),
    );
    expect(getRecord(tables, 'proposal', 'pr1')).toMatchObject({
      status: 'open',
      reviewed_by_actor_id: null,
      reviewed_at: null,
    });
  });

  it("purges an item's proposals with the item", () => {
    const tables: Tables = new Map();
    putRecord(tables, 'item', { id: 'i1', project_id: 'p1' });
    putRecord(tables, 'proposal', { id: 'pr1', item_id: 'i1', status: 'open' });
    putRecord(tables, 'proposal', { id: 'pr2', item_id: null, status: 'open' });
    applyEvent(
      tables,
      event({ seq: 1, type: 'access.revoked', subject: { kind: 'item', id: 'i1' } }),
    );
    expect(getRecord(tables, 'proposal', 'pr1')).toBeUndefined();
    expect(getRecord(tables, 'proposal', 'pr2')).toBeDefined();
  });
});
