import { describe, expect, it } from 'vite-plus/test';
import { snapshotRecords } from './engine.ts';
import type { SyncEvent } from './protocol.ts';
import {
  applyEvent,
  FAVORITES,
  getRecord,
  listRecords,
  PREFERENCES,
  putRecord,
  type Tables,
} from './tables.ts';

function event(
  partial: Partial<SyncEvent> & Pick<SyncEvent, 'seq' | 'type' | 'subject'>,
): SyncEvent {
  return {
    id: `e${partial.seq}`,
    schema_version: 1,
    workspace_id: 'w',
    occurred_at: '2026-12-04T12:00:00Z',
    actor: { id: 'a', kind: 'human' },
    payload: {},
    ...partial,
  };
}

function seeded(): Tables {
  const tables: Tables = new Map();
  putRecord(tables, 'project', { id: 'p1', team_id: 't1' });
  putRecord(tables, 'team', { id: 't1', name: 'Web', member_actor_ids: ['a', 'c'], version: 1 });
  putRecord(tables, 'release', { id: 'r1', project_id: 'p1', name: '1.0' });
  putRecord(tables, 'item', { id: 'i1', project_id: 'p1', release_id: 'r1' });
  putRecord(tables, 'view', { id: 'v1', scope: { kind: 'project', id: 'p1' } });
  putRecord(tables, 'view', { id: 'v2', scope: { kind: 'team', id: 't1' } });
  putRecord(tables, 'view', { id: 'v3', scope: { kind: 'workspace', id: null } });
  return tables;
}

describe('teams, views, releases and favourites', () => {
  it('reads them from a snapshot', () => {
    const records = snapshotRecords({
      seq: 1,
      projects: [],
      statuses: [],
      labels: [],
      cycles: [],
      releases: [{ id: 'r1' }],
      teams: [{ id: 't1' }],
      views: [{ id: 'v1' }],
      favorites: [{ kind: 'team', id: 't1' }],
      items: [],
      item_links: [],
      comments: [],
      attachments: [],
      actors: [],
    });
    expect(records).toEqual(
      expect.arrayContaining([
        { kind: 'release', record: { id: 'r1' } },
        { kind: 'team', record: { id: 't1' } },
        { kind: 'view', record: { id: 'v1' } },
        { kind: FAVORITES.kind, record: { id: FAVORITES.id, list: [{ kind: 'team', id: 't1' }] } },
      ]),
    );
  });

  it('creates, updates and deletes them from events', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'view.created',
        subject: { kind: 'view', id: 'v4' },
        payload: { view: { id: 'v4', name: 'New' } },
      }),
    );
    applyEvent(
      tables,
      event({
        seq: 2,
        type: 'view.updated',
        subject: { kind: 'view', id: 'v4' },
        payload: { changes: { layout: { from: 'list', to: 'board' } }, version: 2 },
      }),
    );
    expect(getRecord(tables, 'view', 'v4')).toEqual({
      id: 'v4',
      name: 'New',
      layout: 'board',
      version: 2,
    });
    applyEvent(
      tables,
      event({ seq: 3, type: 'view.deleted', subject: { kind: 'view', id: 'v4' } }),
    );
    expect(getRecord(tables, 'view', 'v4')).toBeUndefined();
  });

  it('keeps team members sorted', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'team.member_added',
        subject: { kind: 'team', id: 't1' },
        payload: { actor_id: 'b', version: 2 },
      }),
    );
    expect(getRecord(tables, 'team', 't1')).toMatchObject({
      member_actor_ids: ['a', 'b', 'c'],
      version: 2,
    });
    applyEvent(
      tables,
      event({
        seq: 2,
        type: 'team.member_removed',
        subject: { kind: 'team', id: 't1' },
        payload: { actor_id: 'a' },
      }),
    );
    expect(getRecord(tables, 'team', 't1')).toMatchObject({ member_actor_ids: ['b', 'c'] });
  });

  it('clears a deleted release from items', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({ seq: 1, type: 'release.deleted', subject: { kind: 'release', id: 'r1' } }),
    );
    expect(getRecord(tables, 'release', 'r1')).toBeUndefined();
    expect(getRecord(tables, 'item', 'i1')).toMatchObject({ release_id: null });
  });

  it('purges the views and releases of a revoked project, and the views of a deleted team', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({ seq: 1, type: 'access.revoked', subject: { kind: 'project', id: 'p1' } }),
    );
    expect(listRecords(tables, 'release')).toEqual([]);
    expect(listRecords(tables, 'view').map((v) => v.id)).toEqual(['v2', 'v3']);
    applyEvent(
      tables,
      event({ seq: 2, type: 'team.deleted', subject: { kind: 'team', id: 't1' } }),
    );
    expect(listRecords(tables, 'view').map((v) => v.id)).toEqual(['v3']);
  });

  it('replaces the favourites on favorites.changed', () => {
    const tables = seeded();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'favorites.changed',
        subject: { kind: 'actor', id: 'a' },
        payload: { favorites: [{ kind: 'view', id: 'v3' }] },
      }),
    );
    expect(getRecord(tables, FAVORITES.kind, FAVORITES.id)).toEqual({
      id: 'favorites',
      list: [{ kind: 'view', id: 'v3' }],
    });
  });

  it('keeps the synced preferences from the snapshot and preferences.changed', () => {
    const values = { theme: 'dark', contrast: 'system', density: 'compact', language: 'system' };
    const records = snapshotRecords({
      seq: 1,
      projects: [],
      statuses: [],
      labels: [],
      cycles: [],
      preferences: values,
      items: [],
      item_links: [],
      comments: [],
      attachments: [],
      actors: [],
    });
    expect(records).toContainEqual({
      kind: PREFERENCES.kind,
      record: { id: PREFERENCES.id, values },
    });
    const tables = seeded();
    applyEvent(
      tables,
      event({
        seq: 1,
        type: 'preferences.changed',
        subject: { kind: 'actor', id: 'a' },
        payload: { preferences: { ...values, theme: 'light' } },
      }),
    );
    expect(getRecord(tables, PREFERENCES.kind, PREFERENCES.id)).toEqual({
      id: 'preferences',
      values: { ...values, theme: 'light' },
    });
  });
});
