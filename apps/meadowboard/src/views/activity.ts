import type { TimelineEvent } from '../connection/timeline.ts';

/** How the activity names the things an event refers to. Each returns undefined when unknown. */
export interface ActivityNames {
  actor(id: string): string | undefined;
  status(id: string): string | undefined;
  cycle(id: string): string | undefined;
  release(id: string): string | undefined;
  label(id: string): string | undefined;
  item(id: string): string | undefined;
  priority(value: number): string;
  day(value: string): string;
  time(value: string): string;
  list(values: string[]): string;
  /**
   * A workspace field by key, and its value in words; undefined when the field isn't known.
   * Optional, so callers that don't show fields keep working.
   */
  field?(key: string, value: unknown): { name: string; value: string } | undefined;
}

/** One line of the activity: a message key under `activity.` and its arguments. */
export interface ActivityLine {
  key: string;
  params: Record<string, string | number>;
}

type Change = { from?: unknown; to?: unknown };

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** A line for one changed field of `item.updated`, or none for changes not worth showing. */
function fieldLine(field: string, change: Change, names: ActivityNames): ActivityLine | undefined {
  const to = change.to;
  switch (field) {
    case 'title':
      return {
        key: 'renamed',
        params: { from: str(change.from) ?? '', to: str(to) ?? '' },
      };
    case 'body_md':
      return { key: 'description', params: {} };
    case 'priority':
      return typeof to === 'number'
        ? { key: 'priority', params: { priority: names.priority(to) } }
        : undefined;
    case 'status_id': {
      const status = str(to) && names.status(str(to)!);
      return status ? { key: 'status', params: { status } } : { key: 'statusUnknown', params: {} };
    }
    case 'assignee_actor_id': {
      if (!str(to)) return { key: 'unassigned', params: {} };
      const name = names.actor(str(to)!);
      return name ? { key: 'assigned', params: { name } } : { key: 'assignedUnknown', params: {} };
    }
    case 'cycle_id': {
      if (!str(to)) return { key: 'cycleCleared', params: {} };
      const name = names.cycle(str(to)!);
      return name ? { key: 'cycle', params: { name } } : { key: 'cycleUnknown', params: {} };
    }
    case 'release_id': {
      if (!str(to)) return { key: 'releaseCleared', params: {} };
      const name = names.release(str(to)!);
      return name ? { key: 'release', params: { name } } : { key: 'releaseUnknown', params: {} };
    }
    case 'parent_item_id':
      return { key: str(to) ? 'parent' : 'parentCleared', params: {} };
    case 'start_on':
    case 'due_on': {
      const which = field === 'start_on' ? 'start' : 'due';
      return str(to)
        ? { key: which, params: { date: names.day(str(to)!) } }
        : { key: `${which}Cleared`, params: {} };
    }
    case 'estimate':
      return typeof to === 'number'
        ? { key: 'estimate', params: { estimate: to } }
        : { key: 'estimateCleared', params: {} };
    case 'recurrence': {
      const rule = (to ?? null) as { frequency?: unknown; interval?: unknown } | null;
      if (rule === null) return { key: 'recurrenceCleared', params: {} };
      const frequency = str(rule.frequency);
      if (!frequency) return undefined;
      return {
        key: 'recurrence',
        params: { frequency, interval: typeof rule.interval === 'number' ? rule.interval : 1 },
      };
    }
    case 'project_id':
      return { key: 'moved', params: {} };
    default:
      // The number follows a move, the rank a reorder: neither says anything new.
      return undefined;
  }
}

function labelLines(change: { added?: unknown; removed?: unknown }, names: ActivityNames) {
  const lines: ActivityLine[] = [];
  for (const [field, key] of [
    ['added', 'labelsAdded'],
    ['removed', 'labelsRemoved'],
  ] as const) {
    const ids = Array.isArray(change[field]) ? (change[field] as unknown[]).filter(str) : [];
    if (ids.length === 0) continue;
    const known = ids.map((id) => names.label(id as string)).filter((n): n is string => !!n);
    lines.push(
      known.length === ids.length
        ? { key, params: { count: ids.length, labels: names.list(known) } }
        : { key: `${key}Unknown`, params: { count: ids.length } },
    );
  }
  return lines;
}

/**
 * Lines for `custom_fields` changes: one per workspace field ("set Severity to High"), and one
 * for all app fields together.
 */
function customFieldLines(change: unknown, names: ActivityNames): ActivityLine[] {
  const byApp = (change ?? {}) as Record<string, Record<string, Change> | undefined>;
  const lines: ActivityLine[] = [];
  for (const [key, value] of Object.entries(byApp.workspace ?? {})) {
    const to = value?.to ?? null;
    const named = names.field?.(key, to);
    if (!named) lines.push({ key: 'fieldUnknown', params: {} });
    else if (to === null) lines.push({ key: 'fieldCleared', params: { field: named.name } });
    else lines.push({ key: 'fieldSet', params: { field: named.name, value: named.value } });
  }
  if (Object.keys(byApp).some((app) => app !== 'workspace'))
    lines.push({ key: 'customFields', params: {} });
  return lines;
}

/**
 * The lines an event adds to an item's activity, in a stable field order. Events the page does
 * not describe give none, so a newer server's events are skipped rather than shown wrongly.
 */
export function activityLines(event: TimelineEvent, names: ActivityNames): ActivityLine[] {
  const payload = event.payload ?? {};
  const changes = (payload.changes ?? {}) as Record<string, unknown>;
  switch (event.type) {
    case 'item.created':
      return [{ key: 'created', params: {} }];
    case 'item.updated': {
      const lines: ActivityLine[] = [];
      for (const [field, change] of Object.entries(changes)) {
        if (field === 'label_ids') lines.push(...labelLines(change as never, names));
        else if (field === 'custom_fields') lines.push(...customFieldLines(change, names));
        // Closing a recurring item hands its schedule on to the next occurrence.
        else if (field === 'recurrence' && 'status_id' in changes && !(change as Change)?.to)
          lines.push({ key: 'recurrenceMoved', params: {} });
        else {
          const line = fieldLine(field, (change ?? {}) as Change, names);
          if (line) lines.push(line);
        }
      }
      return lines;
    }
    case 'item.confidentiality_changed': {
      const lines: ActivityLine[] = [];
      const confidential = changes.confidential as Change | undefined;
      if (confidential)
        lines.push({ key: confidential.to ? 'confidential' : 'notConfidential', params: {} });
      const embargo = changes.embargo_until as Change | undefined;
      if (embargo)
        lines.push(
          str(embargo.to)
            ? { key: 'embargo', params: { date: names.time(str(embargo.to)!) } }
            : { key: 'embargoLifted', params: {} },
        );
      return lines;
    }
    case 'item.access_granted':
    case 'item.access_revoked': {
      const name = str(payload.actor_id) && names.actor(str(payload.actor_id)!);
      const key = event.type === 'item.access_granted' ? 'accessGranted' : 'accessRevoked';
      return [name ? { key, params: { name } } : { key: `${key}Unknown`, params: {} }];
    }
    case 'item.link_added': {
      const kind = str(payload.kind);
      if (kind !== 'blocks' && kind !== 'relates' && kind !== 'duplicates') return [];
      const item = str(payload.to_item_id) && names.item(str(payload.to_item_id)!);
      return [
        item
          ? { key: `link.${kind}`, params: { item } }
          : { key: `link.${kind}Unknown`, params: {} },
      ];
    }
    case 'item.link_removed':
      return [{ key: 'linkRemoved', params: {} }];
    case 'comment.created':
      return [{ key: 'commented', params: {} }];
    case 'comment.edited':
      return [{ key: 'commentEdited', params: {} }];
    case 'comment.deleted':
      return [{ key: 'commentDeleted', params: {} }];
    case 'comment.erased':
      return [{ key: 'commentErased', params: {} }];
    case 'attachment.added': {
      const name = str((payload.attachment as Record<string, unknown> | undefined)?.name);
      return [
        name ? { key: 'attached', params: { name } } : { key: 'attachedUnknown', params: {} },
      ];
    }
    case 'attachment.removed':
      return [{ key: 'attachmentRemoved', params: {} }];
    case 'proposal.created':
      return [{ key: 'proposed', params: {} }];
    case 'proposal.approved':
      return [{ key: 'proposalApproved', params: {} }];
    case 'proposal.rejected':
      return [{ key: 'proposalRejected', params: {} }];
    default:
      return [];
  }
}

/** What a run needs to know about each line of the activity. */
export interface FoldableLine {
  /** Who made it: the actor and, when delegated, the person it acted for. */
  by: string;
  /** Whether it is a change to the item's fields (only those fold). */
  change: boolean;
  at: string;
}

/** How far apart two changes by one actor can be and still fold together. */
const RUN_GAP_MS = 10 * 60_000;

/**
 * Folds consecutive field changes by the same actor, each within ten minutes of the one before,
 * into one entry. Lines come newest first; each entry keeps its lines in that order and takes
 * the newest one's fields, so a single line reads the same as before.
 */
export function foldRuns<T extends FoldableLine>(lines: T[]): (T & { lines: T[] })[] {
  const entries: (T & { lines: T[] })[] = [];
  for (const line of lines) {
    const last = entries.at(-1);
    const previous = last?.lines.at(-1);
    if (
      last &&
      previous &&
      line.change &&
      previous.change &&
      line.by === previous.by &&
      Math.abs(Date.parse(previous.at) - Date.parse(line.at)) <= RUN_GAP_MS
    ) {
      last.lines.push(line);
    } else {
      entries.push({ ...line, lines: [line] });
    }
  }
  return entries;
}

/** The item properties whose value can show who set it. */
export type SignedProperty = 'status' | 'priority' | 'assignee' | 'labels' | 'cycle' | 'release';

const SIGNED_FIELDS: Record<string, SignedProperty> = {
  status_id: 'status',
  priority: 'priority',
  assignee_actor_id: 'assignee',
  label_ids: 'labels',
  cycle_id: 'cycle',
  release_id: 'release',
};

/**
 * For each property, the newest event that set it: a change to that field, or else the item's
 * creation. Events come newest first; a property the loaded events don't cover is left out.
 */
export function lastSetters(
  events: TimelineEvent[],
): Partial<Record<SignedProperty, TimelineEvent>> {
  const found: Partial<Record<SignedProperty, TimelineEvent>> = {};
  for (const event of events) {
    if (event.type === 'item.updated') {
      const changes = (event.payload?.changes ?? {}) as Record<string, unknown>;
      for (const field of Object.keys(changes)) {
        const property = SIGNED_FIELDS[field];
        if (property) found[property] ??= event;
      }
    } else if (event.type === 'item.created') {
      for (const property of Object.values(SIGNED_FIELDS)) found[property] ??= event;
    }
  }
  return found;
}
