import type {
  Automation,
  AutomationAction,
  AutomationTrigger,
  Field,
} from '../connection/config.ts';
import { simpleConditions } from './filter-words.ts';

/** What a condition row can test. Fields are `field:<key>`. */
export type Subject =
  | 'status'
  | 'status_category'
  | 'priority'
  | 'assignee'
  | 'label'
  | 'cycle'
  | `field:${string}`;

/** Subjects that name entities of one project, so only a project's automation offers them. */
export const PROJECT_SUBJECTS: readonly Subject[] = ['status', 'label', 'cycle'];
export const BUILT_IN_SUBJECTS: readonly Subject[] = [
  'status',
  'status_category',
  'priority',
  'assignee',
  'label',
  'cycle',
];
/** Field types a condition row can test. */
export const CONDITION_FIELD_TYPES = new Set(['select', 'multi_select', 'actor', 'checkbox']);

export type ActionKind =
  | 'setStatus'
  | 'assign'
  | 'addLabel'
  | 'removeLabel'
  | 'setField'
  | 'setPriority'
  | 'setCycle'
  | 'setRelease'
  | 'addComment'
  /** An action the editor has no control for; kept as it is. */
  | 'keep';

export const ACTION_KINDS: readonly Exclude<ActionKind, 'keep'>[] = [
  'setStatus',
  'assign',
  'addLabel',
  'removeLabel',
  'setField',
  'setPriority',
  'setCycle',
  'setRelease',
  'addComment',
];
/** Actions that name a project's status, label, cycle or release. */
export const PROJECT_ACTIONS: readonly ActionKind[] = [
  'setStatus',
  'addLabel',
  'removeLabel',
  'setCycle',
  'setRelease',
];

export const MAX_ACTIONS = 5;
export const NAME_MAX = 100;
export const COMMENT_MAX = 2000;
export const TRIGGERING = '@actor';
export const ME = '@me';
export const NONE = 'none';

export interface ConditionRow {
  key: number;
  subject: Subject | '';
  /** An id, `@me`, `none`, a priority, a category, or `true`/`false` for a checkbox. */
  value: string;
}

export interface ActionRow {
  key: number;
  kind: ActionKind;
  /** The field's key, for `setField`. */
  field: string;
  /** An id, `@actor`, `none`, a priority, a comment or a field value as text. */
  value: string;
  /** The original action, for `keep`. */
  original?: AutomationAction;
}

export interface EditorState {
  name: string;
  projectId: string | null;
  event: AutomationTrigger['event'];
  /** `''` for any change. */
  changed: string;
  conditions: ConditionRow[];
  /** A filter the rows can't show, kept untouched until replaced. */
  customFilter?: unknown;
  actions: ActionRow[];
}

let next = 1;
const rowKey = () => next++;

export const emptyCondition = (): ConditionRow => ({ key: rowKey(), subject: '', value: '' });
export const emptyAction = (kind: ActionKind = 'assign'): ActionRow => ({
  key: rowKey(),
  kind,
  field: '',
  value: kind === 'assign' ? TRIGGERING : '',
});

export function emptyState(projectId: string | null): EditorState {
  return {
    name: '',
    projectId,
    event: 'item.created',
    changed: '',
    conditions: [],
    actions: [emptyAction()],
  };
}

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';

function conditionRow(c: { field: string; op: string; value?: unknown }): ConditionRow | undefined {
  const values = Array.isArray(c.value) ? c.value : [];
  const one = values.length === 1 ? values[0] : undefined;
  const row = (subject: Subject, value: string) => ({ key: rowKey(), subject, value });
  if (c.field.startsWith('field:')) {
    if (c.op === 'eq' && typeof c.value === 'boolean')
      return row(c.field as Subject, String(c.value));
    if ((c.op === 'in' || c.op === 'has_any') && typeof one === 'string')
      return row(c.field as Subject, one);
    return undefined;
  }
  if (c.field === 'label')
    return c.op === 'has_any' && typeof one === 'string' ? row('label', one) : undefined;
  if (!BUILT_IN_SUBJECTS.includes(c.field as Subject) || c.op !== 'in' || values.length !== 1)
    return undefined;
  if (one === null)
    return c.field === 'assignee' || c.field === 'cycle' ? row(c.field, NONE) : undefined;
  return row(c.field as Subject, text(one));
}

function actionRow(action: AutomationAction): ActionRow {
  const args = action.args;
  const row = (kind: ActionKind, value: unknown, field = ''): ActionRow => ({
    key: rowKey(),
    kind,
    field,
    value: value === null ? NONE : text(value),
  });
  const keep = (): ActionRow => ({
    key: rowKey(),
    kind: 'keep',
    field: '',
    value: '',
    original: action,
  });
  if (action.version !== 1) return keep();
  switch (action.name) {
    case 'setStatus':
      return row('setStatus', args.status_id);
    case 'assign':
      return row('assign', args.assignee_actor_id);
    case 'addLabel':
    case 'removeLabel':
      return row(action.name, args.label_id);
    case 'addComment':
      return row('addComment', args.body_md);
    case 'setCustomFieldValue': {
      const value = Array.isArray(args.value) ? args.value : [args.value];
      if (value.length !== 1 || typeof args.key !== 'string') return keep();
      return {
        ...row('setField', value[0]),
        field: args.key,
        value: value[0] === null ? '' : text(value[0]),
      };
    }
    case 'updateItemFields': {
      const fields = (args.fields ?? {}) as Record<string, unknown>;
      const keys = Object.keys(fields);
      if (keys.length !== 1) return keep();
      if (keys[0] === 'priority') return row('setPriority', fields.priority);
      if (keys[0] === 'cycle_id') return row('setCycle', fields.cycle_id);
      if (keys[0] === 'release_id') return row('setRelease', fields.release_id);
      return keep();
    }
    default:
      return keep();
  }
}

/** The editor's state for an existing automation. */
export function fromAutomation(automation: Automation): EditorState {
  const filter = automation.trigger.filter;
  const conditions = filter === undefined || filter === null ? [] : simpleConditions(filter);
  const rows = conditions?.map(conditionRow);
  const editable = rows !== undefined && rows.every((r) => r !== undefined);
  return {
    name: automation.name,
    projectId: automation.project_id,
    event: automation.trigger.event,
    changed: automation.trigger.changed ?? '',
    conditions: editable ? (rows as ConditionRow[]) : [],
    ...(editable ? {} : { customFilter: filter }),
    actions: automation.actions.map(actionRow),
  };
}

function fieldValue(field: Field | undefined, value: string): unknown {
  if (value === '' || value === NONE) return null;
  switch (field?.type) {
    case 'checkbox':
      return value === 'true';
    case 'number':
      return Number(value);
    case 'multi_select':
      return [value];
    default:
      return value;
  }
}

function condition(row: ConditionRow, fields: ReadonlyMap<string, Field>) {
  const subject = row.subject;
  if (subject.startsWith('field:')) {
    const field = fields.get(subject.slice('field:'.length));
    if (field?.type === 'checkbox')
      return { field: subject, op: 'eq', value: row.value === 'true' };
    if (field?.type === 'multi_select')
      return { field: subject, op: 'has_any', value: [row.value] };
    return { field: subject, op: 'in', value: [row.value] };
  }
  if (subject === 'label') return { field: 'label', op: 'has_any', value: [row.value] };
  if (subject === 'priority') return { field: 'priority', op: 'in', value: [Number(row.value)] };
  return { field: subject, op: 'in', value: [row.value === NONE ? null : row.value] };
}

function action(row: ActionRow, fields: ReadonlyMap<string, Field>): AutomationAction {
  const item = { item_id: '@item' };
  const id = (value: string) => (value === NONE ? null : value);
  const make = (name: string, args: Record<string, unknown>) => ({
    name,
    version: 1,
    args: { ...item, ...args },
  });
  switch (row.kind) {
    case 'keep':
      return row.original!;
    case 'setStatus':
      return make('setStatus', { status_id: row.value });
    case 'assign':
      return make('assign', { assignee_actor_id: id(row.value) });
    case 'addLabel':
    case 'removeLabel':
      return make(row.kind, { label_id: row.value });
    case 'setField':
      return make('setCustomFieldValue', {
        app: 'workspace',
        key: row.field,
        value: fieldValue(fields.get(row.field), row.value),
      });
    case 'setPriority':
      return make('updateItemFields', { fields: { priority: Number(row.value) } });
    case 'setCycle':
      return make('updateItemFields', { fields: { cycle_id: id(row.value) } });
    case 'setRelease':
      return make('updateItemFields', { fields: { release_id: id(row.value) } });
    case 'addComment':
      return make('addComment', { body_md: row.value.trim() });
  }
}

/** The trigger and actions the state stands for. */
export function toAutomation(
  state: EditorState,
  fields: readonly Field[],
): { trigger: AutomationTrigger; actions: AutomationAction[] } {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const filter =
    state.customFilter !== undefined
      ? state.customFilter
      : state.conditions.length > 0
        ? { all: state.conditions.map((row) => condition(row, byKey)) }
        : undefined;
  const trigger: AutomationTrigger = {
    event: state.event,
    ...(state.event === 'item.updated' && state.changed ? { changed: state.changed } : {}),
    ...(filter !== undefined ? { filter } : {}),
  };
  return { trigger, actions: state.actions.map((row) => action(row, byKey)) };
}

/** Rows with something missing, by key, before anything is sent. */
export function missing(state: EditorState): Set<number> {
  const out = new Set<number>();
  for (const row of state.conditions) if (!row.subject || !row.value) out.add(row.key);
  for (const row of state.actions) {
    if (row.kind === 'keep' || row.kind === 'assign') continue;
    if (row.kind === 'setField' ? !row.field : !row.value.trim()) out.add(row.key);
    if (row.kind === 'addComment' && row.value.trim().length > COMMENT_MAX) out.add(row.key);
  }
  return out;
}

/**
 * Where a server pointer (`/actions/1/args/status_id`, `/trigger/filter/all/0`) lands: an action
 * row, a condition row, or the trigger as a whole.
 */
export function pointerTarget(
  pointer: string | undefined,
):
  | { area: 'action'; index: number }
  | { area: 'condition'; index: number }
  | { area: 'trigger' }
  | undefined {
  if (!pointer) return undefined;
  const action = /^\/actions\/(\d+)/u.exec(pointer);
  if (action) return { area: 'action', index: Number(action[1]) };
  const condition = /^\/trigger\/filter\/all\/(\d+)/u.exec(pointer);
  if (condition) return { area: 'condition', index: Number(condition[1]) };
  if (pointer.startsWith('/trigger')) return { area: 'trigger' };
  return undefined;
}

/** Fields a project's automation may name: workspace-wide ones and the project's own. */
export const fieldsInScope = (fields: readonly Field[], projectId: string | null) =>
  fields.filter(
    (f) => f.archived_at === null && (f.project_id === null || f.project_id === projectId),
  );
