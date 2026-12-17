import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { inboxEffects } from './inbox.ts';

const context: EffectContext = {
  actorId: 'me',
  mutation: {
    client_mutation_id: 'm1',
    name: 'x',
    version: 1,
    args: {},
    issued_at: '2026-12-04T18:30:00.000Z',
  },
};

describe('inboxEffects', () => {
  const setUp = () => {
    const view: Tables = new Map();
    putRecord(view, 'notification', {
      id: 'n1',
      created_at: '2026-12-04T10:00:00Z',
      read_at: null,
    });
    putRecord(view, 'notification', {
      id: 'n2',
      created_at: '2026-12-04T12:00:00Z',
      read_at: null,
    });
    putRecord(view, 'notification', {
      id: 'n0',
      created_at: '2026-12-01T00:00:00Z',
      read_at: '2026-12-02T00:00:00Z',
    });
    return view;
  };

  it('markNotificationsRead marks the given ids', () => {
    const view = setUp();
    inboxEffects().markNotificationsRead!(view, { notification_ids: ['n2'] }, context);
    expect(getRecord(view, 'notification', 'n2')?.read_at).toBe('2026-12-04T18:30:00.000Z');
    expect(getRecord(view, 'notification', 'n1')?.read_at).toBeNull();
  });

  it('markNotificationsRead marks everything up to a time, keeping earlier read times', () => {
    const view = setUp();
    inboxEffects().markNotificationsRead!(view, { up_to: '2026-12-04T11:00:00Z' }, context);
    expect(getRecord(view, 'notification', 'n1')?.read_at).toBe('2026-12-04T18:30:00.000Z');
    expect(getRecord(view, 'notification', 'n2')?.read_at).toBeNull();
    expect(getRecord(view, 'notification', 'n0')?.read_at).toBe('2026-12-02T00:00:00Z');
  });

  it('markNotificationsUnread clears read_at on the given ids only', () => {
    const view = setUp();
    inboxEffects().markNotificationsUnread!(view, { notification_ids: ['n0', 'n2'] }, context);
    expect(getRecord(view, 'notification', 'n0')?.read_at).toBeNull();
    expect(getRecord(view, 'notification', 'n1')?.read_at).toBeNull();
    expect(getRecord(view, 'notification', 'n2')?.read_at).toBeNull();
  });

  it('archiveNotifications sets archived_at once, and unarchiveNotifications clears it', () => {
    const view = setUp();
    inboxEffects().archiveNotifications!(view, { notification_ids: ['n1'] }, context);
    expect(getRecord(view, 'notification', 'n1')?.archived_at).toBe('2026-12-04T18:30:00.000Z');
    expect(getRecord(view, 'notification', 'n2')?.archived_at).toBeUndefined();
    putRecord(view, 'notification', {
      ...getRecord(view, 'notification', 'n2')!,
      archived_at: '2026-12-01T00:00:00Z',
    });
    inboxEffects().archiveNotifications!(view, { notification_ids: ['n2'] }, context);
    expect(getRecord(view, 'notification', 'n2')?.archived_at).toBe('2026-12-01T00:00:00Z');
    inboxEffects().unarchiveNotifications!(view, { notification_ids: ['n1', 'n2'] }, context);
    expect(getRecord(view, 'notification', 'n1')?.archived_at).toBeNull();
    expect(getRecord(view, 'notification', 'n2')?.archived_at).toBeNull();
  });

  it('snoozeNotifications sets snoozed_until and clears read_at; unsnooze clears it', () => {
    const view = setUp();
    putRecord(view, 'notification', {
      ...getRecord(view, 'notification', 'n1')!,
      read_at: '2026-12-04T11:00:00Z',
    });
    const until = '2026-12-05T08:00:00.000Z';
    inboxEffects().snoozeNotifications!(view, { notification_ids: ['n1'], until }, context);
    expect(getRecord(view, 'notification', 'n1')).toMatchObject({
      snoozed_until: until,
      read_at: null,
    });
    expect(getRecord(view, 'notification', 'n2')?.snoozed_until).toBeUndefined();
    inboxEffects().snoozeNotifications!(view, { notification_ids: ['n2'] }, context);
    expect(getRecord(view, 'notification', 'n2')?.snoozed_until).toBeUndefined();
    inboxEffects().unsnoozeNotifications!(view, { notification_ids: ['n1', 'n2'] }, context);
    expect(getRecord(view, 'notification', 'n1')?.snoozed_until).toBeNull();
    expect(getRecord(view, 'notification', 'n2')?.snoozed_until).toBeUndefined();
  });

  it('approveProposal approves an open proposal and applies the proposed change', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { id: 'i1', status_id: 's1' });
    putRecord(view, 'proposal', {
      id: 'pr1',
      item_id: 'i1',
      status: 'open',
      mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's2' } },
    });
    const effects = inboxEffects({
      setStatus(tables, args) {
        const item = getRecord(tables, 'item', String(args.item_id))!;
        putRecord(tables, 'item', { ...item, status_id: args.status_id });
      },
    });
    effects.approveProposal!(view, { proposal_id: 'pr1' }, context);
    expect(getRecord(view, 'proposal', 'pr1')).toMatchObject({
      status: 'approved',
      reviewed_by_actor_id: 'me',
      reviewed_at: '2026-12-04T18:30:00.000Z',
    });
    expect(getRecord(view, 'item', 'i1')?.status_id).toBe('s2');
  });

  it('approveProposal applies the edited args instead of the proposed ones', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { id: 'i1', status_id: 's1' });
    putRecord(view, 'proposal', {
      id: 'pr1',
      item_id: 'i1',
      status: 'open',
      mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's2' } },
    });
    const effects = inboxEffects({
      setStatus(tables, args) {
        const item = getRecord(tables, 'item', String(args.item_id))!;
        putRecord(tables, 'item', { ...item, status_id: args.status_id });
      },
    });
    effects.approveProposal!(
      view,
      { proposal_id: 'pr1', args: { item_id: 'i1', status_id: 's3' } },
      context,
    );
    expect(getRecord(view, 'item', 'i1')?.status_id).toBe('s3');
  });

  it('rejectProposal rejects an open proposal; neither touches a decided one', () => {
    const view: Tables = new Map();
    putRecord(view, 'proposal', { id: 'pr1', status: 'open' });
    putRecord(view, 'proposal', { id: 'pr2', status: 'approved' });
    const effects = inboxEffects();
    effects.rejectProposal!(view, { proposal_id: 'pr1' }, context);
    effects.rejectProposal!(view, { proposal_id: 'pr2' }, context);
    effects.approveProposal!(view, { proposal_id: 'pr2' }, context);
    expect(getRecord(view, 'proposal', 'pr1')?.status).toBe('rejected');
    expect(getRecord(view, 'proposal', 'pr2')?.status).toBe('approved');
  });

  it('reopenProposal reopens a proposal the actor rejected, and nothing else', () => {
    const view: Tables = new Map();
    putRecord(view, 'proposal', { id: 'pr1', status: 'rejected', reviewed_by_actor_id: 'me' });
    putRecord(view, 'proposal', { id: 'pr2', status: 'rejected', reviewed_by_actor_id: 'other' });
    putRecord(view, 'proposal', { id: 'pr3', status: 'approved', reviewed_by_actor_id: 'me' });
    const effects = inboxEffects();
    for (const id of ['pr1', 'pr2', 'pr3'])
      effects.reopenProposal!(view, { proposal_id: id }, context);
    expect(getRecord(view, 'proposal', 'pr1')).toMatchObject({
      status: 'open',
      reviewed_by_actor_id: null,
      reviewed_at: null,
    });
    expect(getRecord(view, 'proposal', 'pr2')?.status).toBe('rejected');
    expect(getRecord(view, 'proposal', 'pr3')?.status).toBe('approved');
  });
});
