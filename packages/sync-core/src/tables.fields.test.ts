import { describe, expect, it } from 'vite-plus/test';
import { snapshotRecords } from './engine.ts';
import type { SyncEvent } from './protocol.ts';
import { applyEvent, getRecord, listRecords, putRecord, type Tables } from './tables.ts';

function event(
  partial: Partial<SyncEvent> & Pick<SyncEvent, 'seq' | 'type' | 'subject'>,
): SyncEvent {
  return {
    id: `e${partial.seq}`,
    schema_version: 1,
    workspace_id: 'w',
    occurred_at: '2026-12-06T12:00:00Z',
    actor: { id: 'a', kind: 'human' },
    payload: {},
    ...partial,
  };
}

const severity = {
  id: 'f1',
  project_id: 'p1',
  key: 'severity',
  name: 'Severity',
  type: 'select',
  options: [{ id: 'o1', name: 'High', color: 'red' }],
  position: 0,
  archived_at: null,
  version: 1,
};

function seeded(): Tables {
  const tables: Tables = new Map();
  putRecord(tables, 'project', { id: 'p1' });
  putRecord(tables, 'field', severity);
  putRecord(tables, 'field', { ...severity, id: 'f2', project_id: null, key: 'customer' });
  return tables;
}

describe('custom field definitions', () => {
  it('reads them from a snapshot', () => {
    const records = snapshotRecords({
      seq: 1,
      projects: [],
      statuses: [],
      labels: [],
      cycles: [],
      fields: [severity],
      items: [],
      item_links: [],
      comments: [],
      attachments: [],
      actors: [],
    });
    expect(records).toContainEqual({ kind: 'field', record: severity });
  });

  it('adds a created field', () => {
    const tables: Tables = new Map();
    const field = { ...severity, id: 'f3', key: 'area' };
    applyEvent(
      tables,
      event({
        seq: 2,
        type: 'field.created',
        subject: { kind: 'field', id: 'f3', project_id: 'p1' },
        payload: { field },
      }),
    );
    expect(getRecord(tables, 'field', 'f3')).toEqual(field);
  });

  it('applies changes to name, options and position', () => {
    const tables = seeded();
    const options = [
      { id: 'o1', name: 'Critical', color: 'red' },
      { id: 'o2', name: 'Low', color: 'gray' },
    ];
    applyEvent(
      tables,
      event({
        seq: 2,
        type: 'field.updated',
        subject: { kind: 'field', id: 'f1', project_id: 'p1' },
        payload: {
          changes: {
            name: { from: 'Severity', to: 'Impact' },
            options: { from: severity.options, to: options },
            position: { from: 0, to: 10 },
          },
          version: 2,
        },
      }),
    );
    expect(getRecord(tables, 'field', 'f1')).toEqual({
      ...severity,
      name: 'Impact',
      options,
      position: 10,
      version: 2,
    });
  });

  it('archives and unarchives a field, keeping its key', () => {
    const tables = seeded();
    const subject = { kind: 'field', id: 'f2' };
    applyEvent(tables, event({ seq: 2, type: 'field.archived', subject, payload: { version: 2 } }));
    expect(getRecord(tables, 'field', 'f2')).toMatchObject({
      key: 'customer',
      archived_at: '2026-12-06T12:00:00Z',
      version: 2,
    });
    applyEvent(
      tables,
      event({ seq: 3, type: 'field.unarchived', subject, payload: { version: 3 } }),
    );
    expect(getRecord(tables, 'field', 'f2')).toMatchObject({ archived_at: null, version: 3 });
  });

  it("purges a project's fields with the project, and keeps workspace-wide ones", () => {
    const tables = seeded();
    const touched = applyEvent(
      tables,
      event({ seq: 2, type: 'access.revoked', subject: { kind: 'project', id: 'p1' } }),
    );
    expect(listRecords(tables, 'field').map((f) => f.id)).toEqual(['f2']);
    expect(touched.removed).toContainEqual({ kind: 'field', id: 'f1' });
  });
});
