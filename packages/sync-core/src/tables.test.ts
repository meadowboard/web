import { describe, expect, it } from 'vite-plus/test';
import type { SyncEvent } from './protocol.ts';
import { applyEvent, getRecord, putRecord, type Tables } from './tables.ts';

function event(
  partial: Partial<SyncEvent> & Pick<SyncEvent, 'seq' | 'type' | 'subject'>,
): SyncEvent {
  return {
    id: `e${partial.seq}`,
    schema_version: 1,
    workspace_id: 'w',
    occurred_at: '2026-12-02T20:00:00Z',
    actor: { id: 'a', kind: 'human' },
    payload: {},
    ...partial,
  };
}

function seeded(): Tables {
  const tables: Tables = new Map();
  putRecord(tables, 'project', { id: 'p1', name: 'Web' });
  putRecord(tables, 'project', { id: 'p2', name: 'Server' });
  putRecord(tables, 'item', { id: 'i1', project_id: 'p1', title: 'One' });
  putRecord(tables, 'item', { id: 'i2', project_id: 'p2', title: 'Two' });
  putRecord(tables, 'comment', { id: 'c1', item_id: 'i1', body_md: 'Hi' });
  return tables;
}

describe('applyEvent', () => {
  it('creates a record from the snapshot on *.created', () => {
    const tables = seeded();
    const result = applyEvent(
      tables,
      event({
        seq: 1,
        type: 'item.created',
        subject: { kind: 'item', id: 'i3' },
        payload: { item: { id: 'i3', title: 'Three' } },
      }),
    );
    expect(getRecord(tables, 'item', 'i3')).toEqual({ id: 'i3', title: 'Three' });
    expect(result.put).toEqual([{ kind: 'item', id: 'i3' }]);
  });

  it('applies field-level changes on *.updated', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'item.updated',
        subject: { kind: 'item', id: 'i1' },
        payload: { changes: { title: { from: 'One', to: 'Uno' } } },
      }),
    );
    expect(getRecord(tables, 'item', 'i1')).toMatchObject({ title: 'Uno', project_id: 'p1' });
  });

  it('replaces an actor whose data was erased, and adds none', () => {
    const tables = seeded();
    putRecord(tables, 'actor', { id: 'a1', kind: 'human', display_name: 'Ada', note: 'old' });
    const erase = (id: string) =>
      applyEvent(
        tables,
        event({
          seq: 1,
          type: 'actor.erased',
          subject: { kind: 'actor', id },
          payload: { actor: { id, kind: 'human', display_name: 'Erased person', erased: true } },
        }),
      );
    expect(erase('a1').put).toEqual([{ kind: 'actor', id: 'a1' }]);
    expect(getRecord(tables, 'actor', 'a1')).toEqual({
      id: 'a1',
      kind: 'human',
      display_name: 'Erased person',
      erased: true,
    });
    expect(erase('a2').put).toEqual([]);
    expect(getRecord(tables, 'actor', 'a2')).toBeUndefined();
  });

  it('keeps reactions and the resolved state of comments in step with events', () => {
    const tables = seeded();
    const on = (seq: number, type: string, payload: Record<string, unknown>) =>
      applyEvent(tables, event({ seq, type, subject: { kind: 'comment', id: 'c1' }, payload }));
    on(1, 'comment.reaction_added', { item_id: 'i1', emoji: '👍', actor_id: 'a' });
    on(2, 'comment.reaction_added', { item_id: 'i1', emoji: '🎉', actor_id: 'b' });
    on(3, 'comment.reaction_added', { item_id: 'i1', emoji: '👍', actor_id: 'b' });
    expect(getRecord(tables, 'comment', 'c1')?.reactions).toEqual([
      { emoji: '👍', actor_ids: ['a', 'b'] },
      { emoji: '🎉', actor_ids: ['b'] },
    ]);
    on(4, 'comment.reaction_removed', { item_id: 'i1', emoji: '🎉', actor_id: 'b' });
    expect(getRecord(tables, 'comment', 'c1')?.reactions).toEqual([
      { emoji: '👍', actor_ids: ['a', 'b'] },
    ]);
    on(5, 'comment.resolved', {
      item_id: 'i1',
      resolved_at: '2026-12-02T22:00:00Z',
      resolved_by_actor_id: 'a',
    });
    expect(getRecord(tables, 'comment', 'c1')).toMatchObject({
      resolved_at: '2026-12-02T22:00:00Z',
      resolved_by_actor_id: 'a',
    });
    on(6, 'comment.unresolved', { item_id: 'i1' });
    expect(getRecord(tables, 'comment', 'c1')).toMatchObject({
      resolved_at: null,
      resolved_by_actor_id: null,
    });
  });

  it('replaces the body and records edited_at on comment.edited', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'comment.edited',
        subject: { kind: 'comment', id: 'c1' },
        payload: {
          changes: { body_md: { from: 'Hi', to: 'Hello' } },
          edited_at: '2026-12-02T21:00:00Z',
        },
      }),
    );
    expect(getRecord(tables, 'comment', 'c1')).toEqual({
      id: 'c1',
      item_id: 'i1',
      body_md: 'Hello',
      edited_at: '2026-12-02T21:00:00Z',
    });
  });

  it('applies custom field changes nested by app and key', () => {
    const tables = seeded();
    putRecord(tables, 'item', {
      id: 'i1',
      project_id: 'p1',
      custom_fields: { 'com.a': { size: 1, owner: 'x' }, 'com.b': { flag: true } },
    });
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'item.updated',
        subject: { kind: 'item', id: 'i1' },
        payload: {
          changes: {
            custom_fields: {
              'com.a': { size: { from: 1, to: 2 }, owner: { from: 'x', to: null } },
              'com.b': { flag: { from: true, to: null } },
              'com.c': { url: { from: null, to: 'https://c.example' } },
            },
          },
        },
      }),
    );
    expect(getRecord(tables, 'item', 'i1')?.custom_fields).toEqual({
      'com.a': { size: 2 },
      'com.c': { url: 'https://c.example' },
    });
  });

  it('ignores updates for records the client does not have', () => {
    const tables = seeded();
    const result = applyEvent(
      tables,
      event({
        seq: 1,
        type: 'item.updated',
        subject: { kind: 'item', id: 'nope' },
        payload: { changes: { title: { from: 'a', to: 'b' } } },
      }),
    );
    expect(result).toEqual({ put: [], removed: [] });
    expect(getRecord(tables, 'item', 'nope')).toBeUndefined();
  });

  it('removes a deleted item together with its comments', () => {
    const tables = seeded();
    const result = applyEvent(
      tables,
      event({ seq: 1, type: 'item.deleted', subject: { kind: 'item', id: 'i1' } }),
    );
    expect(getRecord(tables, 'item', 'i1')).toBeUndefined();
    expect(getRecord(tables, 'comment', 'c1')).toBeUndefined();
    expect(result.removed).toEqual([
      { kind: 'item', id: 'i1' },
      { kind: 'comment', id: 'c1' },
    ]);
  });

  it('purges a project and everything under it on access.revoked', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({ seq: 1, type: 'access.revoked', subject: { kind: 'project', id: 'p1' } }),
    );

    expect(getRecord(tables, 'project', 'p1')).toBeUndefined();
    expect(getRecord(tables, 'item', 'i1')).toBeUndefined();
    expect(getRecord(tables, 'comment', 'c1')).toBeUndefined();
    expect(getRecord(tables, 'project', 'p2')).toBeDefined();
    expect(getRecord(tables, 'item', 'i2')).toBeDefined();
  });

  it('ignores ephemeral events without changes', () => {
    const tables = seeded();
    const result = applyEvent(
      tables,
      event({ seq: 1, type: 'presence.updated', subject: { kind: 'item', id: 'i1' } }),
    );
    expect(result).toEqual({ put: [], removed: [] });
  });
});
