/**
 * Item filters (`specs/filters.md` in meadowboard/server): parsing, checking and
 * evaluation on local data, so saved views work offline and give the same answer
 * as `POST /v1/items/query`. Tested against the filter conformance vectors.
 */

/** Limits of `specs/filters.md`. */
export const FILTER_MAX_DEPTH = 5;
export const FILTER_MAX_CONDITIONS = 50;
export const FILTER_MAX_VALUES = 100;

/** What relative values are resolved against. */
export interface FilterMoment {
  /** The caller's date, `YYYY-MM-DD`. */
  today: string;
  /** The current instant. */
  now: Date;
  /** The evaluating actor's id. */
  me: string;
}

/** The item fields a filter reads, as the API and the local store hold them. */
export interface FilterableItem {
  id: string;
  project_id: string;
  number: number;
  rank: string;
  status_id: string;
  priority: number;
  assignee_actor_id: string | null;
  created_by: string;
  label_ids: readonly string[];
  cycle_id: string | null;
  release_id: string | null;
  parent_item_id: string | null;
  start_on: string | null;
  due_on: string | null;
  estimate: number | null;
  created_at: string;
  updated_at: string;
  /** When the item entered its status; data written before it was recorded has none. */
  status_changed_at?: string | null;
  confidential: boolean;
  /** Custom field values by namespace and key; `field:<key>` reads `workspace`. */
  custom_fields?: Record<string, Record<string, unknown> | undefined> | null;
}

/** What evaluation needs to know beyond the item itself. */
export interface FilterContext {
  /** The category of a status, or undefined when it is unknown. */
  statusCategory(statusId: string): string | undefined;
  /** The team of a project, or null when it has none. */
  projectTeam(projectId: string): string | null;
}

export type FilterNode =
  | { kind: 'all'; nodes: FilterNode[] }
  | { kind: 'any'; nodes: FilterNode[] }
  | { kind: 'not'; node: FilterNode }
  | FilterCondition;

export interface FilterCondition {
  kind: 'condition';
  field: string;
  op: string;
  /** Lower-case ids, categories or priorities of list operators; `@me` is resolved. */
  values: (string | number)[];
  /** The list holds `null`. */
  null: boolean;
  /**
   * A comparison value: a date (`YYYY-MM-DD`), an instant (ms), an estimate or a boolean, or
   * for a custom field the string, number or boolean `eq` compares with.
   */
  value?: string | number | boolean;
  /** The key of a `field:<key>` condition. */
  key?: string;
}

/** An invalid filter. `pointer` is the JSON pointer of the node at fault. */
export class FilterError extends Error {
  constructor(readonly pointer: string) {
    super(`invalid filter node at "${pointer}"`);
    this.name = 'FilterError';
  }
}

interface FieldSpec {
  ops: string[];
  kind: 'id' | 'category' | 'priority' | 'date' | 'instant' | 'estimate' | 'bool';
  nullable?: boolean;
  me?: boolean;
}

const LIST = ['in', 'not_in'];
const DATE_OPS = ['before', 'on_or_before', 'after', 'on_or_after', 'is_set', 'is_not_set'];

const FIELDS: Record<string, FieldSpec> = {
  project: { ops: LIST, kind: 'id' },
  team: { ops: LIST, kind: 'id', nullable: true },
  status: { ops: LIST, kind: 'id' },
  status_category: { ops: LIST, kind: 'category' },
  priority: { ops: LIST, kind: 'priority' },
  assignee: { ops: LIST, kind: 'id', nullable: true, me: true },
  created_by: { ops: LIST, kind: 'id', me: true },
  label: { ops: ['has_any', 'has_all', 'has_none'], kind: 'id' },
  cycle: { ops: LIST, kind: 'id', nullable: true },
  release: { ops: LIST, kind: 'id', nullable: true },
  parent: { ops: LIST, kind: 'id', nullable: true },
  start_on: { ops: DATE_OPS, kind: 'date' },
  due_on: { ops: DATE_OPS, kind: 'date' },
  estimate: { ops: ['eq', 'lt', 'lte', 'gt', 'gte', 'is_set', 'is_not_set'], kind: 'estimate' },
  created_at: { ops: ['before', 'after'], kind: 'instant' },
  updated_at: { ops: ['before', 'after'], kind: 'instant' },
  status_changed_at: { ops: ['before', 'after'], kind: 'instant' },
  confidential: { ops: ['eq'], kind: 'bool' },
};

/** `field:<key>` conditions: operators don't depend on the field's type (`specs/filters.md`). */
const CUSTOM_PREFIX = 'field:';
const CUSTOM_KEY = /^[a-z][a-z0-9_]{0,31}$/;
const CUSTOM: FieldSpec = {
  ops: [
    'in',
    'not_in',
    'has_any',
    'has_all',
    'has_none',
    'eq',
    'lt',
    'lte',
    'gt',
    'gte',
    'before',
    'on_or_before',
    'after',
    'on_or_after',
    'is_set',
    'is_not_set',
  ],
  kind: 'id',
  nullable: true,
  me: true,
};

const CATEGORIES = ['backlog', 'todo', 'in_progress', 'review', 'done', 'cancelled'];
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const REL_DATE = /^@today(?:([+-])([1-9][0-9]{0,3}))?$/;
const REL_NOW = /^@now-([1-9][0-9]{0,4})([dh])$/;
const ABS_DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const INSTANT =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})$/;
const MAX_REL_DAYS = 3650;
const DAY_MS = 86_400_000;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Parses and checks a filter, resolving relative values against `moment`. Throws FilterError. */
export function parseFilter(raw: unknown, moment: FilterMoment): FilterNode {
  let conditions = 0;
  const node = (v: unknown, ptr: string, depth: number): FilterNode => {
    if (!isObject(v)) throw new FilterError(ptr);
    const keys = Object.keys(v);
    for (const k of ['all', 'any', 'not'] as const) {
      if (!(k in v)) continue;
      if (keys.length !== 1 || depth + 1 > FILTER_MAX_DEPTH) throw new FilterError(ptr);
      if (k === 'not') return { kind: 'not', node: node(v.not, `${ptr}/not`, depth + 1) };
      const list = v[k];
      if (!Array.isArray(list)) throw new FilterError(ptr);
      return { kind: k, nodes: list.map((c, i) => node(c, `${ptr}/${k}/${i}`, depth + 1)) };
    }
    conditions++;
    const c = conditions <= FILTER_MAX_CONDITIONS ? condition(v, moment) : undefined;
    if (!c) throw new FilterError(ptr);
    return c;
  };
  return node(raw, '', 0);
}

function condition(obj: Record<string, unknown>, m: FilterMoment): FilterCondition | undefined {
  const { field, op } = obj;
  if (typeof field !== 'string' || typeof op !== 'string') return undefined;
  const key = field.startsWith(CUSTOM_PREFIX) ? field.slice(CUSTOM_PREFIX.length) : undefined;
  if (key !== undefined && !CUSTOM_KEY.test(key)) return undefined;
  const spec =
    key !== undefined ? CUSTOM : Object.hasOwn(FIELDS, field) ? FIELDS[field] : undefined;
  if (!spec || !spec.ops.includes(op)) return undefined;
  const hasValue = 'value' in obj;
  if (Object.keys(obj).length !== (hasValue ? 3 : 2)) return undefined;
  const c: FilterCondition = { kind: 'condition', field, op, values: [], null: false };
  if (key !== undefined) c.key = key;
  if (op === 'is_set' || op === 'is_not_set') return hasValue ? undefined : c;
  if (!hasValue) return undefined;
  const value = obj.value;
  if (key !== undefined) return custom(c, value, m);
  switch (spec.kind) {
    case 'id':
    case 'category':
    case 'priority':
      return list(c, spec, value, m);
    case 'date': {
      const d = typeof value === 'string' ? parseDate(value, m.today) : undefined;
      if (d === undefined) return undefined;
      return { ...c, value: d };
    }
    case 'instant': {
      const t = typeof value === 'string' ? parseInstant(value, m.now) : undefined;
      if (t === undefined) return undefined;
      return { ...c, value: t };
    }
    case 'estimate':
      if (!isInteger(value) || value < 0 || value > 1000) return undefined;
      return { ...c, value };
    case 'bool':
      if (typeof value !== 'boolean') return undefined;
      return { ...c, value };
  }
  return undefined;
}

function custom(c: FilterCondition, value: unknown, m: FilterMoment): FilterCondition | undefined {
  switch (c.op) {
    case 'in':
    case 'not_in':
      return list(c, CUSTOM, value, m);
    case 'has_any':
    case 'has_all':
    case 'has_none':
      return list(c, { ...CUSTOM, nullable: false, me: false }, value, m);
    case 'eq':
      if (typeof value === 'string' || typeof value === 'boolean') return { ...c, value };
      return typeof value === 'number' && Number.isFinite(value) ? { ...c, value } : undefined;
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte':
      return typeof value === 'number' && Number.isFinite(value) ? { ...c, value } : undefined;
  }
  // before, on_or_before, after, on_or_after
  const d = typeof value === 'string' ? parseDate(value, m.today) : undefined;
  return d === undefined ? undefined : { ...c, value: d };
}

function isInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

function list(
  c: FilterCondition,
  spec: FieldSpec,
  raw: unknown,
  m: FilterMoment,
): FilterCondition | undefined {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > FILTER_MAX_VALUES) return undefined;
  const seen = new Set<string | number>();
  for (const v of raw as unknown[]) {
    if (v === null) {
      if (!spec.nullable || c.null) return undefined;
      c.null = true;
      continue;
    }
    if (spec.kind === 'priority') {
      if (!isInteger(v) || v < 0 || v > 4 || seen.has(v)) return undefined;
      seen.add(v);
      c.values.push(v);
      continue;
    }
    if (typeof v !== 'string') return undefined;
    let key: string;
    let resolved = v;
    if (spec.kind === 'category') {
      if (!CATEGORIES.includes(v)) return undefined;
      key = v;
    } else if (v === '@me' && spec.me) {
      key = v;
      resolved = m.me;
    } else if (UUID.test(v)) {
      key = v.toLowerCase();
    } else {
      return undefined;
    }
    if (seen.has(key)) return undefined;
    seen.add(key);
    c.values.push(resolved.toLowerCase());
  }
  return c;
}

function validDate(y: number, mo: number, d: number): boolean {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseDate(s: string, today: string): string | undefined {
  const rel = REL_DATE.exec(s);
  if (rel) {
    let days = rel[1] ? Number(rel[2]) : 0;
    if (days > MAX_REL_DAYS) return undefined;
    if (rel[1] === '-') days = -days;
    return formatDate(Date.parse(`${today}T00:00:00Z`) + days * DAY_MS);
  }
  const abs = ABS_DATE.exec(s);
  if (!abs || !validDate(Number(abs[1]), Number(abs[2]), Number(abs[3]))) return undefined;
  return s;
}

function parseInstant(s: string, now: Date): number | undefined {
  const rel = REL_NOW.exec(s);
  if (rel) {
    const n = Number(rel[1]);
    if (rel[2] === 'd') return n > MAX_REL_DAYS ? undefined : now.getTime() - n * DAY_MS;
    return n > MAX_REL_DAYS * 24 ? undefined : now.getTime() - n * 3_600_000;
  }
  const abs = INSTANT.exec(s);
  if (!abs || !validDate(Number(abs[1]), Number(abs[2]), Number(abs[3]))) return undefined;
  if (Number(abs[4]) > 23 || Number(abs[5]) > 59 || Number(abs[6]) > 59) return undefined;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : t;
}

const ID_FIELDS: Record<string, (it: FilterableItem, ctx: FilterContext) => string | null> = {
  project: (it) => it.project_id,
  team: (it, ctx) => ctx.projectTeam(it.project_id),
  status: (it) => it.status_id,
  assignee: (it) => it.assignee_actor_id,
  created_by: (it) => it.created_by,
  cycle: (it) => it.cycle_id,
  release: (it) => it.release_id,
  parent: (it) => it.parent_item_id,
};

const COMPARE: Record<string, (a: number | string, b: number | string) => boolean> = {
  before: (a, b) => a < b,
  on_or_before: (a, b) => a <= b,
  after: (a, b) => a > b,
  on_or_after: (a, b) => a >= b,
  eq: (a, b) => a === b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
};

/** Reports whether a parsed filter matches an item. */
export function matchesFilter(node: FilterNode, item: FilterableItem, ctx: FilterContext): boolean {
  switch (node.kind) {
    case 'all':
      return node.nodes.every((n) => matchesFilter(n, item, ctx));
    case 'any':
      return node.nodes.some((n) => matchesFilter(n, item, ctx));
    case 'not':
      return !matchesFilter(node.node, item, ctx);
  }
  return matchesCondition(node, item, ctx);
}

function matchesCondition(c: FilterCondition, item: FilterableItem, ctx: FilterContext): boolean {
  if (c.key !== undefined) return matchesCustom(c, item.custom_fields?.workspace?.[c.key]);
  const idOf = ID_FIELDS[c.field];
  if (idOf) {
    const v = idOf(item, ctx);
    const inList = v === null ? c.null : c.values.includes(v.toLowerCase());
    return c.op === 'not_in' ? !inList : inList;
  }
  switch (c.field) {
    case 'status_category': {
      const cat = ctx.statusCategory(item.status_id);
      const inList = cat !== undefined && c.values.includes(cat);
      return c.op === 'not_in' ? !inList : inList;
    }
    case 'priority': {
      const inList = c.values.includes(item.priority);
      return c.op === 'not_in' ? !inList : inList;
    }
    case 'label': {
      const labels = new Set(item.label_ids.map((l) => l.toLowerCase()));
      if (c.op === 'has_all') return c.values.every((l) => labels.has(String(l)));
      const any = c.values.some((l) => labels.has(String(l)));
      return c.op === 'has_none' ? !any : any;
    }
    case 'start_on':
    case 'due_on':
    case 'estimate':
      return compare(item[c.field], c);
    case 'created_at':
    case 'updated_at':
      return compare(Date.parse(item[c.field]), c);
    case 'status_changed_at':
      return compare(Date.parse(statusChangedAt(item)), c);
    case 'confidential':
      return item.confidential === c.value;
  }
  return false;
}

/** A custom field condition against the item's value (`undefined` or `null`: not set). */
function matchesCustom(c: FilterCondition, v: unknown): boolean {
  const set = v !== undefined && v !== null;
  switch (c.op) {
    case 'is_set':
      return set;
    case 'is_not_set':
      return !set;
    case 'in':
    case 'not_in': {
      const inList = set ? typeof v === 'string' && c.values.includes(v.toLowerCase()) : c.null;
      return c.op === 'not_in' ? !inList : inList;
    }
    case 'has_any':
    case 'has_all':
    case 'has_none': {
      const have = new Set(
        Array.isArray(v) ? v.filter((e) => typeof e === 'string').map((e) => e.toLowerCase()) : [],
      );
      if (c.op === 'has_all') return c.values.every((id) => have.has(String(id)));
      const any = c.values.some((id) => have.has(String(id)));
      return c.op === 'has_none' ? !any : any;
    }
    case 'eq':
      return typeof v === typeof c.value && v === c.value;
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte':
      return typeof v === 'number' && typeof c.value === 'number' && COMPARE[c.op]!(v, c.value);
  }
  return (
    typeof v === 'string' &&
    ABS_DATE.test(v) &&
    typeof c.value === 'string' &&
    (COMPARE[c.op]?.(v, c.value) ?? false)
  );
}

function compare(v: number | string | null, c: FilterCondition): boolean {
  if (c.op === 'is_set') return v !== null;
  if (c.op === 'is_not_set') return v === null;
  if (v === null || c.value === undefined || typeof c.value === 'boolean') return false;
  return COMPARE[c.op]?.(v, c.value) ?? false;
}

/** A built-in field items can be ordered by. */
export type BuiltInOrderField =
  | 'rank'
  | 'priority'
  | 'due_on'
  | 'start_on'
  | 'estimate'
  | 'created_at'
  | 'updated_at'
  | 'status_changed_at'
  | 'number';

/**
 * The order of a query or view (`specs/filters.md`, Order): a built-in field, or `field:<key>` for
 * a custom field defined in the workspace.
 */
export interface FilterOrder {
  field: BuiltInOrderField | `field:${string}`;
  direction?: 'asc' | 'desc';
}

const CUSTOM_ORDER = /^field:[a-z][a-z0-9_]{0,31}$/;

const ORDER_FIELDS = [
  'rank',
  'priority',
  'due_on',
  'start_on',
  'estimate',
  'created_at',
  'updated_at',
  'status_changed_at',
  'number',
];

/** When the item entered its status, or its creation when that wasn't recorded. */
const statusChangedAt = (item: FilterableItem) => item.status_changed_at ?? item.created_at;

/** Reports whether an order is valid. */
export function isFilterOrder(o: unknown): o is FilterOrder {
  return (
    isObject(o) &&
    typeof o.field === 'string' &&
    (ORDER_FIELDS.includes(o.field) || CUSTOM_ORDER.test(o.field)) &&
    (o.direction === undefined || o.direction === 'asc' || o.direction === 'desc')
  );
}

function sortValue(it: FilterableItem, field: BuiltInOrderField): string | number | null {
  switch (field) {
    case 'priority':
      return it.priority === 0 ? null : it.priority;
    case 'created_at':
    case 'updated_at':
      return Date.parse(it[field]);
    case 'status_changed_at':
      return Date.parse(statusChangedAt(it));
    case 'rank':
      return it.rank;
    default:
      return it[field];
  }
}

/** Compares strings by their UTF-8 bytes, as the server compares ranks. */
function compareBytes(a: string, b: string): number {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  for (let i = 0; i < Math.min(ea.length, eb.length); i++) {
    if (ea[i] !== eb[i]) return ea[i]! - eb[i]!;
  }
  return ea.length - eb.length;
}

/** Folds the ASCII letters A–Z to lower case, and nothing else, as the server does. */
const foldAscii = (s: string) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/**
 * The class of a custom field value (`specs/filters.md`, Ordering by a custom field): 1 numbers,
 * 2 strings, 3 booleans, 4 anything else, and null without a value.
 */
function customClass(v: unknown): 1 | 2 | 3 | 4 | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'number') return 1;
  if (typeof v === 'string') return 2;
  if (typeof v === 'boolean') return 3;
  return 4;
}

/** Whether a custom field value orders as a value, rather than as missing. */
export const hasFieldValue = (v: unknown): boolean => customClass(v) !== null;

/**
 * Compares two custom field values in ascending order (`specs/filters.md`, Ordering by a custom
 * field); both have a value.
 */
export function compareFieldValues(a: unknown, b: unknown): number {
  const ca = customClass(a)!;
  const cb = customClass(b)!;
  if (ca !== cb) return ca - cb;
  switch (ca) {
    case 1:
      return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0;
    case 2:
      return compareBytes(foldAscii(a as string), foldAscii(b as string));
    case 3:
      return Number(a) - Number(b);
    default:
      return 0;
  }
}

/** Returns a comparator for an order: values without one last, ties by id. */
export function compareItemsBy(order: FilterOrder = { field: 'rank' }) {
  const desc = order.direction === 'desc';
  const byId = (a: FilterableItem, b: FilterableItem) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (order.field.startsWith('field:')) {
    const key = order.field.slice('field:'.length);
    const value = (it: FilterableItem) => it.custom_fields?.workspace?.[key];
    return (a: FilterableItem, b: FilterableItem): number => {
      const va = value(a);
      const vb = value(b);
      const na = customClass(va) === null;
      const nb = customClass(vb) === null;
      let d = na || nb ? Number(na) - Number(nb) : compareFieldValues(va, vb);
      if (desc && !na && !nb) d = -d;
      return d !== 0 ? d : byId(a, b);
    };
  }
  const field = order.field as BuiltInOrderField;
  return (a: FilterableItem, b: FilterableItem): number => {
    const va = sortValue(a, field);
    const vb = sortValue(b, field);
    let d = 0;
    if (va === null || vb === null) {
      d = va === vb ? 0 : va === null ? 1 : -1;
    } else {
      d =
        typeof va === 'string' && typeof vb === 'string'
          ? compareBytes(va, vb)
          : va < vb
            ? -1
            : va > vb
              ? 1
              : 0;
      if (desc) d = -d;
    }
    return d !== 0 ? d : byId(a, b);
  };
}
