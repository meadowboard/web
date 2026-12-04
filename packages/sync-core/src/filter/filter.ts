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
  confidential: boolean;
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
  /** A comparison value: a date (`YYYY-MM-DD`), an instant (ms), an estimate or a boolean. */
  value?: string | number | boolean;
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
  confidential: { ops: ['eq'], kind: 'bool' },
};

const CATEGORIES = ['backlog', 'todo', 'in_progress', 'done', 'cancelled'];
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
  const spec = Object.hasOwn(FIELDS, field) ? FIELDS[field] : undefined;
  if (!spec || !spec.ops.includes(op)) return undefined;
  const hasValue = 'value' in obj;
  if (Object.keys(obj).length !== (hasValue ? 3 : 2)) return undefined;
  const c: FilterCondition = { kind: 'condition', field, op, values: [], null: false };
  if (op === 'is_set' || op === 'is_not_set') return hasValue ? undefined : c;
  if (!hasValue) return undefined;
  const value = obj.value;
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
    case 'confidential':
      return item.confidential === c.value;
  }
  return false;
}

function compare(v: number | string | null, c: FilterCondition): boolean {
  if (c.op === 'is_set') return v !== null;
  if (c.op === 'is_not_set') return v === null;
  if (v === null || c.value === undefined || typeof c.value === 'boolean') return false;
  return COMPARE[c.op]?.(v, c.value) ?? false;
}

/** The order of a query or view (`specs/filters.md`, Order). */
export interface FilterOrder {
  field:
    | 'rank'
    | 'priority'
    | 'due_on'
    | 'start_on'
    | 'estimate'
    | 'created_at'
    | 'updated_at'
    | 'number';
  direction?: 'asc' | 'desc';
}

const ORDER_FIELDS = [
  'rank',
  'priority',
  'due_on',
  'start_on',
  'estimate',
  'created_at',
  'updated_at',
  'number',
];

/** Reports whether an order is valid. */
export function isFilterOrder(o: unknown): o is FilterOrder {
  return (
    isObject(o) &&
    typeof o.field === 'string' &&
    ORDER_FIELDS.includes(o.field) &&
    (o.direction === undefined || o.direction === 'asc' || o.direction === 'desc')
  );
}

function sortValue(it: FilterableItem, field: FilterOrder['field']): string | number | null {
  switch (field) {
    case 'priority':
      return it.priority === 0 ? null : it.priority;
    case 'created_at':
    case 'updated_at':
      return Date.parse(it[field]);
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

/** Returns a comparator for an order: values without one last, ties by id. */
export function compareItemsBy(order: FilterOrder = { field: 'rank' }) {
  const desc = order.direction === 'desc';
  return (a: FilterableItem, b: FilterableItem): number => {
    const va = sortValue(a, order.field);
    const vb = sortValue(b, order.field);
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
    return d !== 0 ? d : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}
