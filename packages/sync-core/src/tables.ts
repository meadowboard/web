import type { FieldChange, LocalRecord, SetChange, SyncEvent } from './protocol.ts';
import { withoutReaction, withReaction } from './reactions.ts';

/** Records by kind (`project`, `item`, `item_link`, `comment`…) and id. */
export type Tables = Map<string, Map<string, LocalRecord>>;

export interface RecordKey {
  kind: string;
  id: string;
}

/** Snapshot table names and the record kind each holds (the event subject kinds). */
export const SNAPSHOT_TABLES = {
  projects: 'project',
  statuses: 'status',
  labels: 'label',
  cycles: 'cycle',
  releases: 'release',
  teams: 'team',
  views: 'view',
  fields: 'field',
  items: 'item',
  item_links: 'item_link',
  comments: 'comment',
  attachments: 'attachment',
  actors: 'actor',
} as const;

/** Item links have no id of their own; this one is derived from their identity. */
export function itemLinkId(link: { from_item_id: unknown; to_item_id: unknown; kind: unknown }) {
  return `${String(link.from_item_id)}|${String(link.to_item_id)}|${String(link.kind)}`;
}

/**
 * Which kinds hang off a parent record, through which field (a dotted path for a nested
 * field). Purging a parent purges these.
 */
export const CHILDREN: Record<string, { kind: string; field: string }[]> = {
  project: [
    { kind: 'item', field: 'project_id' },
    { kind: 'status', field: 'project_id' },
    { kind: 'label', field: 'project_id' },
    { kind: 'cycle', field: 'project_id' },
    { kind: 'release', field: 'project_id' },
    { kind: 'field', field: 'project_id' },
    { kind: 'view', field: 'scope.id' },
  ],
  team: [{ kind: 'view', field: 'scope.id' }],
  item: [
    { kind: 'comment', field: 'item_id' },
    { kind: 'attachment', field: 'item_id' },
    { kind: 'item_link', field: 'from_item_id' },
    { kind: 'item_link', field: 'to_item_id' },
    { kind: 'proposal', field: 'item_id' },
  ],
};

export function cloneTables(tables: Tables): Tables {
  return new Map([...tables].map(([kind, records]) => [kind, new Map(records)]));
}

export function getRecord(tables: Tables, kind: string, id: string): LocalRecord | undefined {
  return tables.get(kind)?.get(id);
}

export function listRecords(tables: Tables, kind: string): LocalRecord[] {
  return [...(tables.get(kind)?.values() ?? [])];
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

/** The value at a dotted path, such as `scope.id`. */
function fieldAt(record: LocalRecord, path: string): unknown {
  let value: unknown = record;
  for (const key of path.split('.')) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** The kind and id of the one record that holds the caller's favourites, in order. */
export const FAVORITES = { kind: 'favorites', id: 'favorites' } as const;

/**
 * The kind and id of the one record that holds the caller's synced display preferences, as
 * `values` (theme, contrast, density, motion, sidebar, language).
 */
export const PREFERENCES = { kind: 'preferences', id: 'preferences' } as const;

/** Deletes a record and, recursively, everything under it. Returns the keys removed. */
export function purge(tables: Tables, kind: string, id: string): RecordKey[] {
  const removed: RecordKey[] = [];
  if (deleteRecord(tables, kind, id)) removed.push({ kind, id });
  for (const child of CHILDREN[kind] ?? []) {
    for (const record of listRecords(tables, child.kind)) {
      if (fieldAt(record, child.field) === id)
        removed.push(...purge(tables, child.kind, record.id));
    }
  }
  return removed;
}

function isSetChange(change: FieldChange | SetChange): change is SetChange {
  return 'added' in change || 'removed' in change;
}

/** Applies `{ from, to }` and `{ added, removed }` changes to a copy of the record. */
export function applyChanges(
  record: LocalRecord,
  changes: Record<string, FieldChange | SetChange>,
): LocalRecord {
  const next: LocalRecord = { ...record };
  for (const [field, change] of Object.entries(changes)) {
    if (field === 'custom_fields') {
      next.custom_fields = applyCustomFieldChanges(next.custom_fields, change);
    } else if (isSetChange(change)) {
      const current = Array.isArray(next[field]) ? (next[field] as unknown[]) : [];
      const removed = new Set(change.removed ?? []);
      const kept = current.filter((value) => !removed.has(value));
      next[field] = [...kept, ...(change.added ?? []).filter((value) => !kept.includes(value))];
    } else {
      next[field] = change.to;
    }
  }
  return next;
}

type CustomFields = Record<string, Record<string, unknown>>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Applies `custom_fields` changes, nested by app id and key (`{from, to}` per key, `to: null`
 * removes it). An app whose last key is removed is removed too.
 */
function applyCustomFieldChanges(current: unknown, changes: unknown): CustomFields {
  const next: CustomFields = {};
  if (isPlainObject(current)) {
    for (const [app, fields] of Object.entries(current)) {
      if (isPlainObject(fields)) next[app] = { ...fields };
    }
  }
  if (!isPlainObject(changes)) return next;
  for (const [app, keys] of Object.entries(changes)) {
    if (!isPlainObject(keys)) continue;
    const fields = { ...next[app] };
    for (const [key, change] of Object.entries(keys)) {
      if (!isPlainObject(change) || !('to' in change)) continue;
      if (change.to === null) delete fields[key];
      else fields[key] = change.to;
    }
    if (Object.keys(fields).length > 0) next[app] = fields;
    else delete next[app];
  }
  return next;
}

/** Sets or clears one custom field value, as setCustomFieldValue describes. */
export function setCustomField(
  current: unknown,
  app: string,
  key: string,
  value: unknown,
): CustomFields {
  return applyCustomFieldChanges(current, { [app]: { [key]: { to: value ?? null } } });
}

/** Records written and removed while applying an event. */
export interface Touched {
  put: RecordKey[];
  removed: RecordKey[];
}

/** The payload property that holds the full record on create events. */
const CREATED_RECORD: Record<string, string> = {
  'project.created': 'project',
  'status.created': 'status',
  'label.created': 'label',
  'cycle.created': 'cycle',
  'release.created': 'release',
  'team.created': 'team',
  'view.created': 'view',
  'field.created': 'field',
  'item.created': 'item',
  'comment.created': 'comment',
  'attachment.added': 'attachment',
  'notification.created': 'notification',
  'proposal.created': 'proposal',
};

/**
 * Kinds that are not in a snapshot but come from their own lists (`GET /v1/notifications`,
 * `GET /v1/proposals`) and from events. Loading a snapshot keeps them.
 */
export const LISTED_KINDS = ['notification', 'proposal'] as const;

/** The status each proposal event moves a proposal to. */
const PROPOSAL_STATUS: Record<string, string> = {
  'proposal.approved': 'approved',
  'proposal.rejected': 'rejected',
  'proposal.conflict': 'conflict',
  'proposal.superseded': 'superseded',
};

const DELETED = new Set([
  'status.deleted',
  'label.deleted',
  'cycle.deleted',
  'release.deleted',
  'team.deleted',
  'view.deleted',
  'item.deleted',
  'comment.deleted',
  'attachment.removed',
]);

/**
 * Applies one server event to the tables (see `specs/events.md`). Unknown event types are
 * skipped, as the spec requires. Returns the keys it wrote or removed, so storage can
 * persist exactly those.
 */
export function applyEvent(tables: Tables, event: SyncEvent): Touched {
  const touched: Touched = { put: [], removed: [] };
  const { kind, id } = event.subject;
  const payload = event.payload;
  const put = (recordKind: string, record: LocalRecord) => {
    putRecord(tables, recordKind, record);
    touched.put.push({ kind: recordKind, id: record.id });
  };
  const update = (
    recordKind: string,
    recordId: string,
    change: (r: LocalRecord) => LocalRecord,
  ) => {
    const current = getRecord(tables, recordKind, recordId);
    if (current) put(recordKind, change(current));
  };
  const withVersion = (record: LocalRecord): LocalRecord =>
    typeof payload.version === 'number' ? { ...record, version: payload.version } : record;

  if (event.type === 'access.revoked' || DELETED.has(event.type)) {
    touched.removed.push(...purge(tables, kind, id));
    if (event.type === 'label.deleted') {
      for (const item of listRecords(tables, 'item')) {
        const labels = item.label_ids;
        if (Array.isArray(labels) && labels.includes(id)) {
          put('item', { ...item, label_ids: labels.filter((label) => label !== id) });
        }
      }
    }
    if (event.type === 'cycle.deleted') {
      for (const item of listRecords(tables, 'item')) {
        if (item.cycle_id === id) put('item', { ...item, cycle_id: null });
      }
    }
    if (event.type === 'release.deleted') {
      for (const item of listRecords(tables, 'item')) {
        if (item.release_id === id) put('item', { ...item, release_id: null });
      }
    }
    return touched;
  }

  const createdField = CREATED_RECORD[event.type];
  if (createdField) {
    const record = payload[createdField] as LocalRecord | undefined;
    if (record) put(kind, { ...record, id });
    if (event.type === 'project.created') {
      for (const status of (payload.statuses as LocalRecord[] | undefined) ?? [])
        put('status', status);
    }
    return touched;
  }

  switch (event.type) {
    case 'project.archived':
      update(kind, id, (r) => ({ ...r, archived_at: payload.archived_at }));
      break;
    case 'project.unarchived':
      update(kind, id, (r) => ({ ...r, archived_at: null }));
      break;
    case 'field.archived':
      update(kind, id, (r) => withVersion({ ...r, archived_at: event.occurred_at }));
      break;
    case 'field.unarchived':
      update(kind, id, (r) => withVersion({ ...r, archived_at: null }));
      break;
    case 'item.link_added': {
      const link = { from_item_id: id, to_item_id: payload.to_item_id, kind: payload.kind };
      put('item_link', { id: itemLinkId(link), ...link });
      update('item', id, withVersion);
      break;
    }
    case 'item.link_removed': {
      const linkId = itemLinkId({
        from_item_id: id,
        to_item_id: payload.to_item_id,
        kind: payload.kind,
      });
      if (deleteRecord(tables, 'item_link', linkId))
        touched.removed.push({ kind: 'item_link', id: linkId });
      update('item', id, withVersion);
      break;
    }
    case 'team.member_added':
    case 'team.member_removed': {
      const actor = payload.actor_id;
      update(kind, id, (r) => {
        const members = (Array.isArray(r.member_actor_ids) ? r.member_actor_ids : []).filter(
          (m) => m !== actor,
        );
        if (event.type === 'team.member_added') members.push(actor);
        return withVersion({
          ...r,
          member_actor_ids: members.sort((x, y) =>
            String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0,
          ),
        });
      });
      break;
    }
    case 'favorites.changed':
      put(FAVORITES.kind, { id: FAVORITES.id, list: payload.favorites ?? [] });
      break;
    case 'preferences.changed':
      if (payload.preferences && typeof payload.preferences === 'object')
        put(PREFERENCES.kind, { id: PREFERENCES.id, values: payload.preferences });
      break;
    case 'notification.archived':
    case 'notification.unarchived': {
      const archivedAt = event.type === 'notification.archived' ? payload.archived_at : null;
      for (const notificationId of (payload.notification_ids as string[] | undefined) ?? []) {
        update('notification', notificationId, (r) => ({ ...r, archived_at: archivedAt }));
      }
      break;
    }
    case 'notification.snoozed':
    case 'notification.unsnoozed': {
      const snoozed = event.type === 'notification.snoozed';
      for (const notificationId of (payload.notification_ids as string[] | undefined) ?? []) {
        update('notification', notificationId, (r) =>
          snoozed
            ? { ...r, snoozed_until: payload.snoozed_until, read_at: null }
            : { ...r, snoozed_until: null },
        );
      }
      break;
    }
    case 'notification.read':
    case 'notification.unread': {
      const readAt = event.type === 'notification.read' ? payload.read_at : null;
      for (const notificationId of (payload.notification_ids as string[] | undefined) ?? []) {
        update('notification', notificationId, (r) => ({ ...r, read_at: readAt }));
      }
      break;
    }
    case 'proposal.reopened':
      update(kind, id, (r) => ({
        ...r,
        status: 'open',
        reviewed_by_actor_id: null,
        reviewed_at: null,
      }));
      break;
    case 'proposal.approved':
    case 'proposal.rejected':
    case 'proposal.conflict':
    case 'proposal.superseded':
      update(kind, id, (r) => ({
        ...r,
        status: PROPOSAL_STATUS[event.type],
        ...(payload.reviewed_by_actor_id
          ? { reviewed_by_actor_id: payload.reviewed_by_actor_id }
          : {}),
        reviewed_at: event.occurred_at,
      }));
      break;
    case 'actor.erased':
      // The person's name leaves the device: nothing of the old record is kept.
      update(kind, id, () => ({ ...(payload.actor as LocalRecord), id }));
      break;
    case 'comment.reaction_added':
      update(kind, id, (r) => ({
        ...r,
        reactions: withReaction(r.reactions, String(payload.emoji), String(payload.actor_id)),
      }));
      break;
    case 'comment.reaction_removed':
      update(kind, id, (r) => ({
        ...r,
        reactions: withoutReaction(r.reactions, String(payload.emoji), String(payload.actor_id)),
      }));
      break;
    case 'comment.resolved':
      update(kind, id, (r) => ({
        ...r,
        resolved_at: payload.resolved_at,
        resolved_by_actor_id: payload.resolved_by_actor_id,
      }));
      break;
    case 'comment.unresolved':
      update(kind, id, (r) => ({ ...r, resolved_at: null, resolved_by_actor_id: null }));
      break;
    case 'comment.edited':
      update(kind, id, (r) => ({
        ...applyChanges(r, payload.changes as Record<string, FieldChange>),
        edited_at: payload.edited_at,
      }));
      break;
    default: {
      const changes = payload.changes as Record<string, FieldChange | SetChange> | undefined;
      if (changes) update(kind, id, (r) => withVersion(applyChanges(r, changes)));
    }
  }
  return touched;
}
