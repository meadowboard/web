import type { LocalRecord, SyncEvent } from './protocol.ts';

/** Records by kind (`project`, `item`, `comment`…) and id. */
export type Tables = Map<string, Map<string, LocalRecord>>;

export interface RecordKey {
  kind: string;
  id: string;
}

/** Which kinds hang off a parent record, through which field. Purging a parent purges these. */
export const CHILDREN: Record<string, { kind: string; field: string }[]> = {
  project: [
    { kind: 'item', field: 'project_id' },
    { kind: 'status', field: 'project_id' },
    { kind: 'label', field: 'project_id' },
    { kind: 'cycle', field: 'project_id' },
  ],
  item: [
    { kind: 'comment', field: 'item_id' },
    { kind: 'attachment', field: 'item_id' },
  ],
};

export function cloneTables(tables: Tables): Tables {
  return new Map([...tables].map(([kind, records]) => [kind, new Map(records)]));
}

export function getRecord(tables: Tables, kind: string, id: string): LocalRecord | undefined {
  return tables.get(kind)?.get(id);
}

export function putRecord(tables: Tables, kind: string, record: LocalRecord): void {
  let records = tables.get(kind);
  if (!records) {
    records = new Map();
    tables.set(kind, records);
  }
  records.set(record.id, record);
}

export function deleteRecord(tables: Tables, kind: string, id: string): boolean {
  return tables.get(kind)?.delete(id) ?? false;
}

/** Deletes a record and, recursively, everything under it. Returns the keys removed. */
export function purge(tables: Tables, kind: string, id: string): RecordKey[] {
  const removed: RecordKey[] = [];
  if (deleteRecord(tables, kind, id)) removed.push({ kind, id });
  for (const child of CHILDREN[kind] ?? []) {
    for (const record of [...(tables.get(child.kind)?.values() ?? [])]) {
      if (record[child.field] === id) removed.push(...purge(tables, child.kind, record.id));
    }
  }
  return removed;
}

/** The action of an event type: `item.updated` → `updated`. */
function eventAction(type: string): string {
  return type.slice(type.lastIndexOf('.') + 1);
}

/**
 * Applies one server event to the tables. Returns the keys it touched (written or removed),
 * so storage can persist exactly those.
 */
export function applyEvent(
  tables: Tables,
  event: SyncEvent,
): { put: RecordKey[]; removed: RecordKey[] } {
  const { kind, id } = event.subject;
  const key = { kind, id };

  if (event.type === 'access.revoked') return { put: [], removed: purge(tables, kind, id) };

  switch (eventAction(event.type)) {
    case 'created': {
      const snapshot = event.payload.snapshot ?? { id };
      putRecord(tables, kind, { ...snapshot, id });
      return { put: [key], removed: [] };
    }
    case 'deleted':
      return { put: [], removed: purge(tables, kind, id) };
    default: {
      const changes = event.payload.changes;
      const current = getRecord(tables, kind, id);
      if (!changes || !current) return { put: [], removed: [] };
      const next: LocalRecord = { ...current };
      for (const [field, change] of Object.entries(changes)) next[field] = change.to;
      putRecord(tables, kind, next);
      return { put: [key], removed: [] };
    }
  }
}
