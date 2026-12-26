import type { OptimisticEffect } from '../engine.ts';
import type { LocalRecord } from '../protocol.ts';
import {
  deleteRecord,
  getRecord,
  itemLinkId,
  listRecords,
  purge,
  putRecord,
  setCustomField,
  type Tables,
} from '../tables.ts';
import { withoutReaction, withReaction } from '../reactions.ts';
import { rankBetween } from './rank.ts';

/**
 * Optimistic effects of the item and comment mutations, each exactly as its mutation spec
 * describes under "Optimistic client effect" (`specs/mutations/<name>.md`). Effects never
 * change `version`, and do nothing when their target is missing.
 */

const UPDATABLE_FIELDS = [
  'title',
  'body_md',
  'priority',
  'cycle_id',
  'release_id',
  'parent_item_id',
  'start_on',
  'due_on',
  'estimate',
] as const;
const STATUS_ORDER = ['backlog', 'todo'] as const;

function updateItem(
  view: Tables,
  args: Record<string, unknown>,
  change: (item: LocalRecord) => Partial<LocalRecord>,
): void {
  const item = getRecord(view, 'item', String(args.item_id));
  if (item) putRecord(view, 'item', { ...item, ...change(item) });
}

interface Criterion {
  id: unknown;
  text: string;
  met: boolean;
}

function criteriaOf(item: LocalRecord): Criterion[] {
  return Array.isArray(item.criteria) ? (item.criteria as Criterion[]) : [];
}

function labelIds(item: LocalRecord): unknown[] {
  return Array.isArray(item.label_ids) ? item.label_ids : [];
}

/** The project's first status in category `backlog`, else `todo` (see createItem). */
function defaultStatus(view: Tables, projectId: unknown): string | undefined {
  const statuses = listRecords(view, 'status')
    .filter((s) => s.project_id === projectId)
    .toSorted((a, b) => Number(a.position) - Number(b.position));
  for (const category of STATUS_ORDER) {
    const found = statuses.find((s) => s.category === category);
    if (found) return found.id;
  }
  return undefined;
}

/** A provisional rank after every item of the project. The server's value replaces it. */
function rankAfterLast(view: Tables, projectId: unknown): string {
  let last = '';
  for (const item of listRecords(view, 'item')) {
    if (item.project_id === projectId && typeof item.rank === 'string' && item.rank > last) {
      last = item.rank;
    }
  }
  // Any string with `last` as a proper prefix sorts after it byte by byte.
  return `${last}~`;
}

/** The target project's first status in the given category (see `specs/data-model.md`). */
function statusInCategory(view: Tables, projectId: unknown, category: unknown): string | undefined {
  return listRecords(view, 'status')
    .filter((s) => s.project_id === projectId && s.category === category)
    .toSorted((a, b) => Number(a.position) - Number(b.position))[0]?.id;
}

const byRank = (a: LocalRecord, b: LocalRecord) => {
  const left = typeof a.rank === 'string' ? a.rank : '';
  const right = typeof b.rank === 'string' ? b.rank : '';
  return left < right ? -1 : left > right ? 1 : 0;
};

const has = (args: Record<string, unknown>, key: string) => key in args;

export const itemEffects: Record<string, OptimisticEffect> = {
  createItem(view, args, { mutation }) {
    if (getRecord(view, 'item', String(args.item_id))) return;
    putRecord(view, 'item', {
      id: String(args.item_id),
      project_id: args.project_id,
      number: null,
      title: typeof args.title === 'string' ? args.title.trim() : '',
      body_md: has(args, 'body_md') ? args.body_md : '',
      status_id: has(args, 'status_id') ? args.status_id : defaultStatus(view, args.project_id),
      priority: has(args, 'priority') ? args.priority : 0,
      assignee_actor_id: args.assignee_actor_id ?? null,
      cycle_id: args.cycle_id ?? null,
      release_id: args.release_id ?? null,
      start_on: args.start_on ?? null,
      due_on: args.due_on ?? null,
      estimate: args.estimate ?? null,
      parent_item_id: args.parent_item_id ?? null,
      label_ids: Array.isArray(args.label_ids) ? [...args.label_ids] : [],
      rank: rankAfterLast(view, args.project_id),
      confidential: args.confidential ?? false,
      embargo_until: args.embargo_until ?? null,
      custom_fields: {},
      status_changed_at: mutation.issued_at,
      version: 1,
    });
  },

  deleteItem(view, args) {
    const id = String(args.item_id);
    if (!getRecord(view, 'item', id)) return;
    purge(view, 'item', id);
    for (const child of listRecords(view, 'item')) {
      if (child.parent_item_id === id) putRecord(view, 'item', { ...child, parent_item_id: null });
    }
  },

  moveItem(view, args, { mutation }) {
    const item = getRecord(view, 'item', String(args.item_id));
    if (!item) return;
    const target = has(args, 'project_id') ? args.project_id : item.project_id;
    const changesProject = target !== item.project_id;
    let rank = item.rank;
    if (has(args, 'after_item_id')) {
      const others = listRecords(view, 'item')
        .filter((other) => other.project_id === target && other.id !== item.id)
        .toSorted(byRank);
      const index =
        args.after_item_id === null ? -1 : others.findIndex((o) => o.id === args.after_item_id);
      // An anchor the client does not have: leave the position to the server.
      if (args.after_item_id === null || index >= 0) {
        const before = index >= 0 ? others[index]?.rank : undefined;
        const after = others[index + 1]?.rank;
        rank =
          rankBetween(
            typeof before === 'string' ? before : undefined,
            typeof after === 'string' ? after : undefined,
          ) ?? rank;
      }
    } else if (changesProject) {
      rank = rankAfterLast(view, target);
    }
    if (!changesProject) {
      putRecord(view, 'item', { ...item, rank });
      return;
    }
    const category = getRecord(view, 'status', String(item.status_id))?.category;
    putRecord(view, 'item', {
      ...item,
      project_id: target,
      rank,
      number: null,
      status_id: statusInCategory(view, target, category) ?? defaultStatus(view, target) ?? null,
      status_changed_at: mutation.issued_at,
      label_ids: [],
      cycle_id: null,
      release_id: null,
      parent_item_id: null,
    });
    for (const child of listRecords(view, 'item')) {
      if (child.parent_item_id === item.id) {
        putRecord(view, 'item', { ...child, parent_item_id: null });
      }
    }
  },

  // The item enters the new status now; setting the status it has changes nothing.
  setStatus: (view, args, { mutation }) =>
    updateItem(view, args, (item) =>
      item.status_id === args.status_id
        ? {}
        : { status_id: args.status_id, status_changed_at: mutation.issued_at },
    ),

  assign: (view, args) =>
    updateItem(view, args, () => ({ assignee_actor_id: args.assignee_actor_id })),

  updateItemFields: (view, args) =>
    updateItem(view, args, (item) => {
      const fields = (args.fields ?? {}) as Record<string, unknown>;
      const change: Partial<LocalRecord> = {};
      for (const name of UPDATABLE_FIELDS) {
        if (!(name in fields)) continue;
        const value = fields[name];
        change[name] = name === 'title' && typeof value === 'string' ? value.trim() : value;
      }
      // A new due day moves the schedule's anchor to it; no due day means no schedule.
      if ('due_on' in fields && item.recurrence && typeof item.recurrence === 'object') {
        change.recurrence =
          typeof fields.due_on === 'string'
            ? { ...(item.recurrence as object), anchor_on: fields.due_on }
            : null;
      }
      return change;
    }),

  // The server refuses a schedule on an item without a due day; so does the effect.
  setItemRecurrence: (view, args) =>
    updateItem(view, args, (item) => {
      const rule = args.recurrence as { frequency?: unknown; interval?: unknown } | null;
      if (rule === null) return { recurrence: null };
      if (typeof item.due_on !== 'string') return {};
      return {
        recurrence: {
          frequency: rule.frequency,
          interval: typeof rule.interval === 'number' ? rule.interval : 1,
          anchor_on: item.due_on,
        },
      };
    }),

  // A label of a group replaces the item's other labels of that group.
  addLabel: (view, args) =>
    updateItem(view, args, (item) => {
      const labels = labelIds(item);
      if (labels.includes(args.label_id)) return { label_ids: labels };
      const group = getRecord(view, 'label', String(args.label_id))?.parent_label_id;
      const kept = group
        ? labels.filter((id) => getRecord(view, 'label', String(id))?.parent_label_id !== group)
        : labels;
      return { label_ids: [...kept, args.label_id] };
    }),

  removeLabel: (view, args) =>
    updateItem(view, args, (item) => ({
      label_ids: labelIds(item).filter((id) => id !== args.label_id),
    })),

  setConfidential: (view, args) =>
    updateItem(view, args, () => ({
      confidential: args.confidential,
      embargo_until: args.embargo_until,
    })),

  // "The local time" is when the mutation was issued, so replays give the same result.
  archiveItem: (view, args, { mutation }) =>
    updateItem(view, args, (item) => ({ archived_at: item.archived_at || mutation.issued_at })),

  unarchiveItem: (view, args) => updateItem(view, args, () => ({ archived_at: null })),

  setCustomFieldValue: (view, args) =>
    updateItem(view, args, (item) => ({
      custom_fields: setCustomField(
        item.custom_fields,
        String(args.app),
        String(args.key),
        args.value,
      ),
    })),

  // Acceptance criteria (addCriterion, updateCriterion, removeCriterion).
  addCriterion: (view, args) =>
    updateItem(view, args, (item) => {
      const criteria = criteriaOf(item);
      if (criteria.some((c) => c.id === args.criterion_id)) return {};
      const text = typeof args.text === 'string' ? args.text.trim() : '';
      return { criteria: [...criteria, { id: args.criterion_id, text, met: false }] };
    }),

  updateCriterion: (view, args) =>
    updateItem(view, args, (item) => {
      const fields = (args.fields ?? {}) as { text?: unknown; met?: unknown };
      return {
        criteria: criteriaOf(item).map((c) =>
          c.id !== args.criterion_id
            ? c
            : {
                ...c,
                ...(typeof fields.text === 'string' ? { text: fields.text.trim() } : {}),
                ...(typeof fields.met === 'boolean' ? { met: fields.met } : {}),
              },
        ),
      };
    }),

  removeCriterion: (view, args) =>
    updateItem(view, args, (item) => ({
      criteria: criteriaOf(item).filter((c) => c.id !== args.criterion_id),
    })),

  // A claim says who works on an item until when (claimItem, releaseClaim).
  claimItem: (view, args, { actorId, mutation }) =>
    updateItem(view, args, () => {
      if (!actorId) return {};
      const lease = typeof args.lease_minutes === 'number' ? args.lease_minutes : 30;
      const expires = new Date(Date.parse(mutation.issued_at) + lease * 60_000).toISOString();
      return { claimed_by_actor_id: actorId, claim_expires_at: expires };
    }),

  releaseClaim: (view, args) =>
    updateItem(view, args, () => ({ claimed_by_actor_id: null, claim_expires_at: null })),

  // Links are commutative and may join items of different projects.
  linkItems(view, args) {
    if (args.from_item_id === args.to_item_id) return;
    if (!getRecord(view, 'item', String(args.from_item_id))) return;
    const link = { from_item_id: args.from_item_id, to_item_id: args.to_item_id, kind: args.kind };
    putRecord(view, 'item_link', { id: itemLinkId(link), ...link });
  },

  unlinkItems(view, args) {
    deleteRecord(
      view,
      'item_link',
      itemLinkId({ from_item_id: args.from_item_id, to_item_id: args.to_item_id, kind: args.kind }),
    );
  },

  addComment(view, args, { actorId }) {
    if (!getRecord(view, 'item', String(args.item_id))) return;
    putRecord(view, 'comment', {
      id: String(args.comment_id),
      item_id: args.item_id,
      parent_comment_id: args.parent_comment_id ?? null,
      author_actor_id: actorId ?? null,
      body_md: args.body_md,
      edited_at: null,
      reactions: [],
      resolved_at: null,
      resolved_by_actor_id: null,
    });
  },

  editComment(view, args, { mutation }) {
    const comment = getRecord(view, 'comment', String(args.comment_id));
    if (!comment) return;
    // The spec's "local time" is the time the mutation was issued, so replays agree.
    putRecord(view, 'comment', {
      ...comment,
      body_md: args.body_md,
      edited_at: mutation.issued_at,
    });
  },

  // Deleting a comment deletes its replies too.
  deleteComment(view, args) {
    const id = String(args.comment_id);
    for (const reply of listRecords(view, 'comment')) {
      if (reply.parent_comment_id === id) deleteRecord(view, 'comment', reply.id);
    }
    deleteRecord(view, 'comment', id);
  },

  addReaction(view, args, { actorId }) {
    const comment = getRecord(view, 'comment', String(args.comment_id));
    if (!comment || !actorId) return;
    putRecord(view, 'comment', {
      ...comment,
      reactions: withReaction(comment.reactions, String(args.emoji), actorId),
    });
  },

  removeReaction(view, args, { actorId }) {
    const comment = getRecord(view, 'comment', String(args.comment_id));
    if (!comment || !actorId) return;
    putRecord(view, 'comment', {
      ...comment,
      reactions: withoutReaction(comment.reactions, String(args.emoji), actorId),
    });
  },

  // "The client's current time" is when the mutation was issued, so replays agree.
  resolveComment(view, args, { actorId, mutation }) {
    const comment = getRecord(view, 'comment', String(args.comment_id));
    if (!comment || comment.resolved_at) return;
    putRecord(view, 'comment', {
      ...comment,
      resolved_at: mutation.issued_at,
      resolved_by_actor_id: actorId ?? null,
    });
  },

  unresolveComment(view, args) {
    const comment = getRecord(view, 'comment', String(args.comment_id));
    if (!comment) return;
    putRecord(view, 'comment', { ...comment, resolved_at: null, resolved_by_actor_id: null });
  },

  addAttachment(view, args, { actorId }) {
    if (!getRecord(view, 'item', String(args.item_id))) return;
    putRecord(view, 'attachment', {
      id: String(args.attachment_id),
      item_id: args.item_id,
      url: args.url,
      name: args.name,
      mime_type: args.mime_type ?? null,
      preview_url: args.preview_url ?? null,
      source_app_actor_id: null,
      created_by_actor_id: actorId ?? null,
    });
  },

  removeAttachment(view, args) {
    deleteRecord(view, 'attachment', String(args.attachment_id));
  },
};
