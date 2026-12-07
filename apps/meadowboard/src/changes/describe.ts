import type { DiffChange, DiffEntry, DiffNote, DiffOp, DiffSection } from '@meadowboard/ui';
import type {
  ChangeSetEffect,
  ChangeSetPreview,
  ChangeSetStep,
  ChangeSetStepPreview,
} from '../connection/change-sets.ts';
import type { ConfigSchema, WorkspaceConfig } from '../connection/config.ts';
import type { MessageValues } from '../i18n/i18n.ts';

/**
 * Describes a change set's steps in words, as `DiffList` sections: one for the workspace,
 * then one per project (new projects first), each grouped by kind in the order kinds are
 * built. With a preview, entries come from the configuration events each step would record;
 * without one (an applied or discarded set, or while the preview loads), from the steps.
 */

/** Configured kinds, in the order they can be built (`specs/config.md`, Schema). */
export const KIND_ORDER = [
  'project',
  'team',
  'status',
  'label',
  'cycle',
  'release',
  'field',
  'view',
  'automation',
  'settings',
] as const;

export interface DescribeContext {
  t(key: string, values?: MessageValues): string;
  has(key: string): boolean;
  n(value: number): string;
  list(items: Iterable<string>): string;
  /** The name of an actor, if known locally. */
  actorName?(id: string): string | undefined;
  /** Whether the viewer is an owner or admin; others see `permission.denied` as a note. */
  canApply?: boolean;
  /** The set was applied: the preview is what it did, and notes say so in the past tense. */
  applied?: boolean;
  /**
   * An applied set's `inverse_steps`. Their creates name what the set deleted, which the
   * configuration no longer has.
   */
  inverseSteps?: readonly ChangeSetStep[] | null;
}

export interface DescribedChanges {
  sections: DiffSection[];
  /** "Adds 1 project and 5 statuses. Changes 1 view." Empty when there is nothing. */
  summary: string;
  /** Entries that can't be applied, in step order. */
  problems: { entryId: string; title: string; text: string }[];
  /** How many entries there are, for "Apply 14 changes". */
  count: number;
}

type Entity = Record<string, unknown> & { id?: string };

interface Draft {
  id: string;
  kind: string;
  op: DiffOp;
  /** The project section it belongs to, or null for the workspace. */
  projectId: string | null;
  title: string;
  changes: DiffChange[];
  notes: DiffNote[];
  problem?: string;
  step: number;
}

const OPS: Record<string, DiffOp> = {
  created: 'add',
  updated: 'change',
  deleted: 'remove',
  archived: 'archive',
  unarchived: 'restore',
  member_added: 'member_add',
  member_removed: 'member_remove',
};

const OP_LABEL: Record<DiffOp, string> = {
  add: 'diff.op.add',
  change: 'diff.op.change',
  remove: 'diff.op.remove',
  archive: 'diff.op.archive',
  restore: 'diff.op.restore',
  member_add: 'diff.op.memberAdd',
  member_remove: 'diff.op.memberRemove',
};

/** Mutation name prefixes and the operation they stand for, when the schema doesn't say. */
const NAME_OPS: [string, DiffOp][] = [
  ['create', 'add'],
  ['delete', 'remove'],
  ['unarchive', 'restore'],
  ['archive', 'archive'],
  ['add', 'member_add'],
  ['remove', 'member_remove'],
  ['update', 'change'],
  ['ship', 'change'],
  ['reopen', 'change'],
];

const ID_KEY = /^(?:.*_)?id$/;

/** "description_md" → "Description", "lead_actor_id" → "Lead actor". */
function humanise(key: string): string {
  const words = key.replace(/_(id|ids|md)$/, '').replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

export function describeChangeSet(
  steps: readonly ChangeSetStep[],
  preview: ChangeSetPreview | undefined,
  config: WorkspaceConfig | undefined,
  schema: ConfigSchema | undefined,
  ctx: DescribeContext,
): DescribedChanges {
  const t = (key: string, values?: MessageValues) => ctx.t(key, values);

  // Names of everything known: the configuration, then whatever the set creates.
  const names = new Map<string, string>();
  const kindOf = new Map<string, string>();
  const projectOf = new Map<string, string | null>();
  const newProjects = new Set<string>();

  const nameOf = (entity: Entity): string | undefined => {
    if (typeof entity.name === 'string' && entity.name) return entity.name;
    if (typeof entity.name_key === 'string' && ctx.has(entity.name_key)) return t(entity.name_key);
    if (typeof entity.key === 'string') return entity.key;
    if (typeof entity.title === 'string') return entity.title;
    return undefined;
  };
  const remember = (kind: string, value: object | undefined) => {
    const entity = value as Entity | undefined;
    if (!entity || typeof entity.id !== 'string') return;
    const name = nameOf(entity);
    if (name) names.set(entity.id, name);
    kindOf.set(entity.id, kind);
    const project = kind === 'project' ? entity.id : entity.project_id;
    if (typeof project === 'string' || project === null) projectOf.set(entity.id, project);
  };

  if (config) {
    for (const p of config.projects) {
      remember('project', p.project);
      for (const s of p.statuses) remember('status', s);
      for (const l of p.labels) remember('label', l);
      for (const c of p.cycles) remember('cycle', c);
      for (const r of p.releases) remember('release', r);
    }
    for (const team of config.teams) remember('team', team);
    for (const view of config.views) remember('view', view);
    for (const field of config.fields) remember('field', field);
    for (const automation of config.automations) remember('automation', automation);
  }

  const unknown = (kind: string, id: string) => {
    const noun = ctx.has(`diff.noun.${kind}`) ? t(`diff.noun.${kind}`) : kind;
    return t('diff.unknown', { kind: noun, id: id.slice(0, 8) });
  };

  const kindLabel = (kind: string): string =>
    ctx.has(`diff.kind.${kind}`) ? t(`diff.kind.${kind}`) : humanise(kind);

  const resolve = (id: string, key: string): string => {
    const name = names.get(id);
    if (name) return name;
    if (/actor/.test(key)) return ctx.actorName?.(id) ?? unknown('actor', id);
    const kind = kindOf.get(id) ?? key.replace(/(_ids?|_id)$/, '').replace(/^.*_/, '');
    return unknown(kind, id);
  };

  const formatValue = (key: string, value: unknown): string | undefined => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'boolean') return t(value ? 'diff.value.on' : 'diff.value.off');
    if (typeof value === 'number') return ctx.n(value);
    if (typeof value === 'string') {
      if (ID_KEY.test(key) && /^[0-9a-f-]{36}$/i.test(value)) return resolve(value, key);
      if (key === 'color' && ctx.has(`labels.color.${value}`)) return t(`labels.color.${value}`);
      return value.length > 80 ? `${value.slice(0, 79)}…` : value;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) return t('diff.value.none');
      const parts = value.map((v) =>
        isObject(v)
          ? (nameOf(v) ?? t('diff.value.edited'))
          : (formatValue(key.replace(/s$/, ''), v) ?? ''),
      );
      return ctx.list(parts);
    }
    return t('diff.value.edited');
  };

  const propertyLabel = (kind: string, key: string): string => {
    for (const k of [`diff.prop.${kind}.${key}`, `diff.prop.${key}`]) if (ctx.has(k)) return t(k);
    return humanise(key);
  };

  const changesOf = (kind: string, raw: unknown): DiffChange[] => {
    if (!isObject(raw)) return [];
    const out: DiffChange[] = [];
    for (const [key, change] of Object.entries(raw)) {
      if (!isObject(change)) continue;
      const label = propertyLabel(kind, key);
      if ('added' in change || 'removed' in change) {
        const added = formatValue(key, change.added ?? []);
        const removed = formatValue(key, change.removed ?? []);
        const row: DiffChange = { label };
        if (Array.isArray(change.removed) && change.removed.length) row.before = removed;
        if (Array.isArray(change.added) && change.added.length) row.after = added;
        out.push(row);
        continue;
      }
      const before = formatValue(key, change.from);
      const after = formatValue(key, change.to);
      out.push({
        label,
        ...(before !== undefined ? { before } : {}),
        ...(after !== undefined ? { after } : {}),
      });
    }
    return out;
  };

  const drafts: Draft[] = [];

  const stepNotes = (sp: ChangeSetStepPreview | undefined): Pick<Draft, 'notes' | 'problem'> => {
    const notes: DiffNote[] = [];
    if (!sp) return { notes };
    if (sp.items_affected > 0)
      notes.push({
        text: t(ctx.applied ? 'diff.note.movedItems' : 'diff.note.movesItems', {
          count: sp.items_affected,
        }),
      });
    if (sp.irreversible) notes.push({ text: t('diff.note.irreversible'), tone: 'danger' });
    if (sp.status !== 'rejected' || !sp.reason_key) return { notes };
    if (sp.reason_key === 'permission.denied' && ctx.canApply === false) {
      notes.push({ text: t('diff.note.needsAdmin') });
      return { notes };
    }
    // Our own message first; then the server's, for reasons this client doesn't know yet.
    const key = `reason.${sp.reason_key}`;
    return {
      notes,
      problem: ctx.has(key) ? t(key) : sp.title || t('reason.unknown', { key: sp.reason_key }),
    };
  };

  const fromEffect = (effect: ChangeSetEffect, step: number, index: number): Draft => {
    const [kind = effect.subject.kind, verb = ''] = effect.type.split(/\.(.*)/s);
    const op = OPS[verb] ?? 'change';
    const id = effect.subject.id;
    const payload = effect.payload;
    let entity = isObject(payload[kind]) ? (payload[kind] as Entity) : undefined;
    if (kind === 'settings') entity = undefined;
    if (op === 'add') {
      remember(kind, entity ?? { id });
      if (kind === 'project') {
        newProjects.add(id);
        for (const s of Array.isArray(payload.statuses) ? payload.statuses : [])
          if (isObject(s)) remember('status', s as Entity);
      }
    }
    const projectId =
      kind === 'project'
        ? id
        : (effect.subject.project_id ??
          (entity && typeof entity.project_id === 'string' ? entity.project_id : null) ??
          projectOf.get(id) ??
          null);
    let title = kind === 'settings' ? t('diff.settings') : (names.get(id) ?? unknown(kind, id));
    let changes = changesOf(kind, payload.changes);
    if (op === 'member_add' || op === 'member_remove') {
      const actor = typeof payload.actor_id === 'string' ? payload.actor_id : '';
      changes = [];
      title = t('diff.member', { actor: resolve(actor, 'actor_id'), subject: title });
    }
    if (kind === 'status' && op === 'remove' && typeof payload.replacement_status_id === 'string')
      changes = [
        {
          label: propertyLabel(kind, 'replacement_status_id'),
          after: resolve(payload.replacement_status_id, 'status_id'),
        },
      ];
    return {
      id: `${step}.${index}`,
      kind,
      op,
      projectId,
      title,
      changes,
      notes: [],
      step,
    };
  };

  const opOfStep = (name: string): DiffOp => {
    const found = schema?.kinds.flatMap((k) => k.mutations).find((m) => m.name === name);
    if (found?.op === 'create') return 'add';
    if (found?.op === 'delete') return 'remove';
    for (const [prefix, op] of NAME_OPS) {
      if (!name.startsWith(prefix)) continue;
      if (found?.op === 'member' || op !== 'member_add' || /Member$/.test(name)) return op;
    }
    return 'change';
  };

  const kindOfStep = (name: string): string => {
    const found = schema?.kinds.find((k) => k.mutations.some((m) => m.name === name));
    if (found) return found.kind;
    const noun = name.replace(/^[a-z]+/, '').replace(/Member$/, '');
    if (noun === 'WorkspaceSettings') return 'settings';
    return lowerFirst(noun);
  };

  const fromStep = (step: ChangeSetStep, index: number): Draft => {
    const kind = kindOfStep(step.name);
    const op = opOfStep(step.name);
    const args = step.args;
    const idOf = (v: unknown) => (typeof v === 'string' ? v : undefined);
    const id = idOf(args[`${kind}_id`]) ?? `step-${index}`;
    const fields = isObject(args.fields) ? args.fields : args;
    if (op === 'add') {
      remember(kind, { ...fields, id });
      if (kind === 'project') newProjects.add(id);
    }
    const projectId =
      kind === 'project'
        ? id
        : (idOf(args.project_id) ??
          (isObject(args.scope) && args.scope.kind === 'project' ? idOf(args.scope.id) : null) ??
          projectOf.get(id) ??
          null);
    let title = kind === 'settings' ? t('diff.settings') : (names.get(id) ?? unknown(kind, id));
    const changes: DiffChange[] = [];
    if (op === 'change') {
      for (const [key, value] of Object.entries(fields)) {
        if (key === `${kind}_id`) continue;
        const after = formatValue(key, value);
        changes.push({
          label: propertyLabel(kind, key),
          ...(after !== undefined ? { after } : {}),
        });
      }
    }
    if (op === 'member_add' || op === 'member_remove')
      title = t('diff.member', {
        actor: resolve(idOf(args.actor_id) ?? '', 'actor_id'),
        subject: title,
      });
    return { id: `${index}`, kind, op, projectId, title, changes, notes: [], step: index };
  };

  // What an applied set deleted is gone from the configuration; the steps that undo it recreate
  // it with its previous values, names included.
  for (const step of ctx.inverseSteps ?? []) {
    if (opOfStep(step.name) !== 'add') continue;
    const kind = kindOfStep(step.name);
    const id = step.args[`${kind}_id`];
    if (typeof id !== 'string' || names.has(id)) continue;
    remember(kind, { ...(isObject(step.args.fields) ? step.args.fields : step.args), id });
  }

  steps.forEach((step, index) => {
    const sp = preview?.steps.find((s) => s.index === index);
    const notes = stepNotes(sp);
    const made =
      sp && sp.effects.length > 0
        ? sp.effects.map((effect, i) => fromEffect(effect, index, i))
        : [fromStep(step, index)];
    // Notes and a problem belong to the step: put them on its last entry.
    const last = made.at(-1)!;
    last.notes = notes.notes;
    if (notes.problem) last.problem = notes.problem;
    drafts.push(...made);
  });

  // Sections: the workspace, then new projects, then the others, each by name.
  const sectionIds: (string | null)[] = [];
  for (const d of drafts) if (!sectionIds.includes(d.projectId)) sectionIds.push(d.projectId);
  const sectionName = (id: string | null) => (id === null ? '' : (names.get(id) ?? id));
  sectionIds.sort((a, b) => {
    if (a === null || b === null) return a === null ? (b === null ? 0 : -1) : 1;
    const na = newProjects.has(a) ? 0 : 1;
    const nb = newProjects.has(b) ? 0 : 1;
    return na - nb || sectionName(a).localeCompare(sectionName(b));
  });

  const kinds = (list: Draft[]) => {
    const seen = [...new Set(list.map((d) => d.kind))];
    const rank = (k: string) => {
      const i = (KIND_ORDER as readonly string[]).indexOf(k);
      return i === -1 ? KIND_ORDER.length : i;
    };
    return seen.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  };

  const sections: DiffSection[] = sectionIds.map((projectId) => {
    const inSection = drafts.filter((d) => d.projectId === projectId);
    const label =
      projectId === null
        ? t('diff.section.workspace')
        : newProjects.has(projectId)
          ? t('diff.section.newProject', { name: sectionName(projectId) })
          : t('diff.section.project', { name: sectionName(projectId) });
    return {
      id: projectId ?? 'workspace',
      label,
      groups: kinds(inSection).map((kind) => {
        const entries = inSection.filter((d) => d.kind === kind);
        return {
          id: kind,
          label: kindLabel(kind),
          accessibleLabel: t('diff.group', { kind: kindLabel(kind), count: entries.length }),
          entries: entries.map((d): DiffEntry => ({
            id: d.id,
            op: d.op,
            opLabel: t(OP_LABEL[d.op]),
            title: d.title,
            ...(d.changes.length ? { changes: d.changes } : {}),
            ...(d.notes.length ? { notes: d.notes } : {}),
            ...(d.problem ? { problem: d.problem } : {}),
          })),
        };
      }),
    };
  });

  return {
    sections,
    summary: summarise(drafts, ctx),
    problems: drafts
      .filter((d) => d.problem)
      .map((d) => ({ entryId: d.id, title: d.title, text: d.problem! })),
    count: drafts.length,
  };
}

/** "Adds 1 project and 5 statuses. Changes 1 view. Removes 2 labels." */
function summarise(drafts: Draft[], ctx: DescribeContext): string {
  const verbs: [string, DiffOp[]][] = [
    ['diff.summary.adds', ['add', 'restore']],
    ['diff.summary.changes', ['change', 'member_add', 'member_remove']],
    ['diff.summary.removes', ['remove', 'archive']],
  ];
  const sentences: string[] = [];
  for (const [key, ops] of verbs) {
    const counts = new Map<string, number>();
    for (const d of drafts)
      if (ops.includes(d.op)) counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
    if (counts.size === 0) continue;
    const ordered = [...counts].sort(
      ([a], [b]) =>
        (KIND_ORDER as readonly string[]).indexOf(a) - (KIND_ORDER as readonly string[]).indexOf(b),
    );
    const parts = ordered.map(([kind, count]) =>
      ctx.has(`diff.summary.${kind}`)
        ? ctx.t(`diff.summary.${kind}`, { count })
        : ctx.t('diff.summary.other', { count, kind }),
    );
    sentences.push(ctx.t(key, { things: ctx.list(parts) }));
  }
  return sentences.join(' ');
}
