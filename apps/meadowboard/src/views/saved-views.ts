import {
  matchesFilter,
  parseFilter,
  type FilterContext,
  type FilterNode,
} from '@meadowboard/sync-core';
import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { useRoute, type LocationQuery } from 'vue-router';
import type { LocalRecord } from '@meadowboard/sync-core';
import { useAccount } from '../connection/account.ts';
import type { Field } from '../connection/config.ts';
import { applicableFields } from '../fields/item-fields.ts';
import {
  useRecords,
  type Item,
  type Project,
  type SavedView,
  type Status,
} from '../workspace/index.ts';
import { isFieldParam, NO_CYCLE, NOT_SET, UNASSIGNED } from './item-filters.ts';
import { localToday } from './releases.ts';

/**
 * Saved views of a project (`specs/views.md`). The filter bar keeps its filters in the URL, so
 * a view is saved from the URL and opened by turning its filter back into URL parameters, plus
 * `view=<id>` to say which view is open. Filters the bar cannot show (made through the API, with
 * `any`, `not` or other fields) still apply: the view's own filter is then evaluated as well.
 */

export type ViewLayout = SavedView['layout'];

/** The route of each layout. */
export const LAYOUT_ROUTES: Record<ViewLayout, string> = {
  list: 'project',
  board: 'board',
  table: 'table',
  timeline: 'timeline',
  calendar: 'calendar',
};

export const LAYOUT_ICONS = {
  list: 'layout-list',
  board: 'layout-board',
  table: 'layout-table',
  timeline: 'layout-timeline',
  calendar: 'calendar',
} as const;

/** The fields a board can split into swimlanes (`sub_group_by`), as the `lanes` URL parameter. */
export const LANES = ['assignee', 'priority'] as const;
/** A built-in grouping, or a custom field's: `field:<key>`. */
export type Lane = (typeof LANES)[number] | `field:${string}`;

/** A custom field as a lane or a property: `field:` and the field's key. */
export type FieldProperty = `field:${string}`;
export const isFieldProperty = (value: unknown): value is FieldProperty =>
  typeof value === 'string' && /^field:[a-z][a-z0-9_]{0,31}$/u.test(value);
/** The custom field properties among `values`, once each, in their order. */
const fieldProperties = (values: readonly unknown[]): FieldProperty[] => [
  ...new Set(values.filter(isFieldProperty)),
];

/** A field name as a lane, if it is one: built in, or `field:` and a valid key. */
export const asLane = (field: unknown): Lane | undefined =>
  LANES.includes(field as (typeof LANES)[number]) || isFieldProperty(field)
    ? (field as Lane)
    : undefined;

/** The swimlanes asked for in the URL, if any. */
export function lanesFromQuery(query: LocationQuery): Lane | undefined {
  const value = query.lanes;
  return asLane(Array.isArray(value) ? value[0] : value);
}

/** The grouping of a list asked for in the URL (`group`), if not the default by status. */
export function groupFromQuery(query: LocationQuery): Lane | undefined {
  const value = query.group;
  return asLane(Array.isArray(value) ? value[0] : value);
}

/**
 * The grouping a view saves: status columns on a board, split into swimlanes when asked; a
 * list's grouping when it isn't the default by status.
 */
export function groupingFromQuery(
  layout: ViewLayout,
  query: LocationQuery,
): { group_by: string | null; sub_group_by: string | null } {
  if (layout === 'list') return { group_by: groupFromQuery(query) ?? null, sub_group_by: null };
  if (layout !== 'board') return { group_by: null, sub_group_by: null };
  return { group_by: 'status', sub_group_by: lanesFromQuery(query) ?? null };
}

/**
 * The item properties the table can show as columns (a view's `properties`), in their order.
 * The title is always shown.
 */
export const TABLE_PROPERTIES = [
  'key',
  'status',
  'priority',
  'assignee',
  'labels',
  'cycle',
  'release',
  'start_on',
  'due_on',
  'estimate',
  'updated_at',
  'status_changed_at',
] as const;
export type TableProperty = (typeof TABLE_PROPERTIES)[number];

/** The custom field columns the table shows, from the URL's `show`, in their order. */
export function tableFieldColumnsFromQuery(query: LocationQuery): FieldProperty[] {
  const value = query.show;
  const show = Array.isArray(value) ? value[0] : value;
  return typeof show === 'string' ? fieldProperties(show.split(',')) : [];
}

/** The table columns shown: all but those the URL's `hide` lists. At least one stays. */
export function tableColumnsFromQuery(query: LocationQuery): TableProperty[] {
  const value = query.hide;
  const hide = new Set(String((Array.isArray(value) ? value[0] : value) ?? '').split(','));
  const shown = TABLE_PROPERTIES.filter((property) => !hide.has(property));
  return shown.length > 0 ? shown : [...TABLE_PROPERTIES];
}

/**
 * The properties the server gives a view created without any. Views made before the client
 * chose properties have them, so they mean "the layout's default" rather than a choice.
 */
const SERVER_DEFAULT_PROPERTIES = ['key', 'status', 'priority', 'assignee'];
export const isServerDefault = (properties: readonly string[]) =>
  properties.length === SERVER_DEFAULT_PROPERTIES.length &&
  SERVER_DEFAULT_PROPERTIES.every((property) => properties.includes(property));

/** The URL's `hide` for a list of shown table columns: empty when all are shown. */
export function hideFromColumns(shown: readonly string[]): string {
  const known = shown.filter((p) => TABLE_PROPERTIES.includes(p as TableProperty));
  if (known.length === 0 || isServerDefault(shown)) return '';
  return TABLE_PROPERTIES.filter((p) => !known.includes(p)).join(',');
}

/** The item properties a list row can show besides its title (a view's `properties`). */
export const LIST_PROPERTIES = [
  'priority',
  'key',
  'status',
  'labels',
  'due_on',
  'estimate',
  'status_changed_at',
  'assignee',
] as const;
export type ListProperty = (typeof LIST_PROPERTIES)[number];
/** What a row or card can show: a built-in property or a custom field. */
export type RowProperty = ListProperty | FieldProperty;
/** What a list row shows unless the URL or the view says otherwise. */
export const DEFAULT_LIST_PROPERTIES: readonly ListProperty[] = [
  'priority',
  'key',
  'status',
  'labels',
  'assignee',
];

/** The properties a board card can show besides its title; its column is its status. */
export const BOARD_PROPERTIES = LIST_PROPERTIES.filter(
  (property): property is Exclude<ListProperty, 'status'> => property !== 'status',
);
/** What a board card shows unless the URL or the view says otherwise. */
export const DEFAULT_BOARD_PROPERTIES = DEFAULT_LIST_PROPERTIES.filter((p) => p !== 'status');

/** The properties rows or cards of `layout` can show, and the ones they show by default. */
const ROW_PROPERTIES = {
  list: { all: LIST_PROPERTIES, defaults: DEFAULT_LIST_PROPERTIES },
  board: { all: BOARD_PROPERTIES, defaults: DEFAULT_BOARD_PROPERTIES },
} as const;
type RowLayout = keyof typeof ROW_PROPERTIES;

/** The properties among `values` that rows of `layout` can show: built-ins in order, then fields. */
const known = (layout: RowLayout, values: readonly string[]): RowProperty[] => [
  ...ROW_PROPERTIES[layout].all.filter((property) => values.includes(property)),
  ...fieldProperties(values),
];

/**
 * The properties list rows (or board cards) show: the URL's `show`, or the default ones. At
 * least one stays.
 */
export function listPropertiesFromQuery(
  query: LocationQuery,
  layout: RowLayout = 'list',
): RowProperty[] {
  const value = query.show;
  const show = Array.isArray(value) ? value[0] : value;
  const defaults = [...ROW_PROPERTIES[layout].defaults];
  if (typeof show !== 'string') return defaults;
  const shown = known(layout, show.split(','));
  return shown.length > 0 ? shown : defaults;
}

/** The URL's `show` for the properties rows (or cards) show: empty for the default ones. */
export function showFromProperties(
  properties: readonly string[],
  layout: RowLayout = 'list',
): string {
  const shown: readonly string[] = known(layout, properties);
  const defaults: readonly string[] = ROW_PROPERTIES[layout].defaults;
  const isDefault =
    shown.length === defaults.length && defaults.every((property) => shown.includes(property));
  return shown.length === 0 || isDefault || isServerDefault(properties) ? '' : shown.join(',');
}

/** The properties a view saves: the table's columns or the list's row properties. */
export function propertiesFromQuery(
  layout: ViewLayout,
  query: LocationQuery,
): { properties?: string[] } {
  if (layout === 'table')
    return { properties: [...tableColumnsFromQuery(query), ...tableFieldColumnsFromQuery(query)] };
  if (layout === 'list' || layout === 'board')
    return { properties: listPropertiesFromQuery(query, layout) };
  return {};
}

/** The layout of a project page; the Backlog is a list. */
export function layoutOfRoute(name: unknown): ViewLayout {
  if (name === 'board' || name === 'table' || name === 'timeline' || name === 'calendar')
    return name;
  return 'list';
}

interface Condition {
  field: string;
  op: string;
  /** A list for the bar's list fields, one relative instant for the time in status. */
  value: (string | number | boolean | null)[] | string;
}

const first = (query: LocationQuery, name: string) => {
  const value = query[name];
  return typeof value === 'string' ? value : '';
};
const list = (query: LocationQuery, name: string) =>
  [...new Set(first(query, name).split(','))].filter((value) => value !== '');

/** The filter bar's URL parameters as a filter tree. The title search is not saved. */
export function filterFromQuery(
  query: LocationQuery,
  fieldTypes?: ReadonlyMap<string, string>,
): { all: Condition[] } {
  const all: Condition[] = [];
  const status = list(query, 'status');
  if (status.length > 0) all.push({ field: 'status', op: 'in', value: status });
  const assignee = list(query, 'assignee');
  if (assignee.length > 0) {
    all.push({
      field: 'assignee',
      op: 'in',
      value: assignee.map((id) => (id === UNASSIGNED ? null : id)),
    });
  }
  const priority = list(query, 'priority')
    .map(Number)
    .filter((value) => Number.isInteger(value) && value >= 0 && value <= 4);
  if (priority.length > 0) all.push({ field: 'priority', op: 'in', value: priority });
  const label = list(query, 'label');
  if (label.length > 0) all.push({ field: 'label', op: 'has_any', value: label });
  const cycle = list(query, 'cycle');
  if (cycle.length > 0) {
    all.push({
      field: 'cycle',
      op: 'in',
      value: cycle.map((id) => (id === NO_CYCLE ? null : id)),
    });
  }
  // Time in status: longer than N days, as a relative instant so the view stays current.
  const waiting = list(query, 'waiting')
    .map(Number)
    .filter((days) => Number.isInteger(days) && days >= 1 && days <= 3650);
  if (waiting.length > 0) {
    all.push({ field: 'status_changed_at', op: 'before', value: `@now-${Math.min(...waiting)}d` });
  }
  // Custom fields, in URL order: `f.<key>`. Checkbox values are `true`/`false`; others are ids,
  // with `none` for no value. The field's type decides the operator, so it is passed in.
  for (const name of Object.keys(query).filter(isFieldParam).toSorted()) {
    const key = name.slice(2);
    const values = list(query, name);
    if (values.length === 0) continue;
    const type = fieldTypes?.get(key);
    if (type === 'checkbox') {
      // Both ticked and not ticked is no filter at all.
      if (values.length === 1 && (values[0] === 'true' || values[0] === 'false'))
        all.push({ field: `field:${key}`, op: 'eq', value: [values[0] === 'true'] });
    } else if (type === 'multi_select' && !values.includes(NOT_SET)) {
      all.push({ field: `field:${key}`, op: 'has_any', value: values });
    } else {
      all.push({
        field: `field:${key}`,
        op: 'in',
        value: values.map((id) => (id === NOT_SET ? null : id)),
      });
    }
  }
  return { all };
}

/**
 * The URL parameter and operator of each field the filter bar shows. A function, since the
 * filter bar's module imports this one.
 */
const barFields = (): Record<string, { param: string; op: string; none?: string }> => ({
  status: { param: 'status', op: 'in' },
  assignee: { param: 'assignee', op: 'in', none: UNASSIGNED },
  priority: { param: 'priority', op: 'in' },
  label: { param: 'label', op: 'has_any' },
  cycle: { param: 'cycle', op: 'in', none: NO_CYCLE },
});

/**
 * A view's filter as the filter bar's URL parameters, or undefined when the bar cannot show
 * it: anything but one `all` of conditions the bar offers, each field at most once.
 */
export function queryFromFilter(filter: unknown): Record<string, string> | undefined {
  if (!filter || typeof filter !== 'object') return undefined;
  const all = (filter as { all?: unknown }).all;
  if (Object.keys(filter).length !== 1 || !Array.isArray(all)) return undefined;
  const query: Record<string, string> = {};
  const fields = barFields();
  for (const node of all) {
    if (!node || typeof node !== 'object') return undefined;
    const { field, op, value } = node as { field?: unknown; op?: unknown; value?: unknown };
    if (typeof field === 'string' && field.startsWith('field:')) {
      const param = `f.${field.slice('field:'.length)}`;
      const values = fieldParamValues(op, value);
      if (values === undefined || param in query) return undefined;
      query[param] = values.join(',');
      continue;
    }
    if (field === 'status_changed_at') {
      const days = op === 'before' && typeof value === 'string' && /^@now-(\d+)d$/.exec(value);
      if (!days || 'waiting' in query) return undefined;
      query.waiting = days[1]!;
      continue;
    }
    const bar = typeof field === 'string' ? fields[field] : undefined;
    if (!bar || op !== bar.op || !Array.isArray(value) || bar.param in query) return undefined;
    const values: string[] = [];
    for (const v of value) {
      if (v === null && bar.none) values.push(bar.none);
      else if (typeof v === 'number' && field === 'priority') values.push(String(v));
      else if (typeof v === 'string' && field !== 'priority' && !v.startsWith('@')) values.push(v);
      else return undefined;
    }
    query[bar.param] = values.join(',');
  }
  return query;
}

/**
 * A custom field condition as the bar's values, or undefined when the bar can't show it: `in`
 * of ids and null, `has_any` of ids, or `eq` of one boolean.
 */
function fieldParamValues(op: unknown, value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  if (op === 'eq')
    return value.length === 1 && typeof value[0] === 'boolean' ? [String(value[0])] : undefined;
  if (op !== 'in' && op !== 'has_any') return undefined;
  const values: string[] = [];
  for (const v of value) {
    if (v === null && op === 'in') values.push(NOT_SET);
    else if (typeof v === 'string' && v !== NOT_SET && !v.startsWith('@')) values.push(v);
    else return undefined;
  }
  return values;
}

/** The `sort` URL values of the list and the table that an item order can hold. */
const SORT_ORDERS: Record<string, string> = {
  id: 'number',
  priority: 'priority',
  start: 'start_on',
  due: 'due_on',
  estimate: 'estimate',
  updated: 'updated_at',
  changed: 'status_changed_at',
};

/** The URL's `sort` as a view order; a sort that an order cannot hold is the manual order. */
export function orderFromQuery(query: LocationQuery): {
  field: string;
  direction: 'asc' | 'desc';
} {
  const sort = first(query, 'sort');
  const descending = sort.startsWith('-');
  const column = descending ? sort.slice(1) : sort;
  // A custom field's column orders by the field (specs/filters.md, Ordering by a custom field).
  const field = isFieldProperty(column) ? column : SORT_ORDERS[column];
  return field
    ? { field, direction: descending ? 'desc' : 'asc' }
    : { field: 'rank', direction: 'asc' };
}

/** A view order as the URL's `sort`, empty for the manual order. */
export function sortFromOrder(order: SavedView['order_by'] | undefined): string {
  const column = isFieldProperty(order?.field)
    ? order.field
    : Object.entries(SORT_ORDERS).find(([, field]) => field === order?.field)?.[0];
  if (!column) return '';
  return `${order?.direction === 'desc' ? '-' : ''}${column}`;
}

/** The address of a view: its layout's page with its filter and order. */
export function viewLocation(view: SavedView, project: Project) {
  const query: Record<string, string> = { ...queryFromFilter(view.filter) };
  const sort = sortFromOrder(view.order_by);
  if (sort) query.sort = sort;
  const lanes = view.layout === 'board' ? asLane(view.sub_group_by) : undefined;
  if (lanes) query.lanes = lanes;
  const group = view.layout === 'list' ? asLane(view.group_by) : undefined;
  if (group) query.group = group;
  const hide = view.layout === 'table' ? hideFromColumns(view.properties ?? []) : '';
  if (hide) query.hide = hide;
  const show =
    view.layout === 'list' || view.layout === 'board'
      ? showFromProperties(view.properties ?? [], view.layout)
      : view.layout === 'table'
        ? fieldProperties(view.properties ?? []).join(',')
        : '';
  if (show) query.show = show;
  query.view = view.id;
  return { name: LAYOUT_ROUTES[view.layout], params: { projectKey: project.key }, query };
}

/** A filter with its lists sorted, so two filters can be compared as JSON. */
function canonical(filter: { all: Condition[] }): string {
  return JSON.stringify(
    filter.all
      .map((c) => ({
        ...c,
        value: Array.isArray(c.value)
          ? c.value.toSorted((a, b) => String(a).localeCompare(String(b)))
          : c.value,
      }))
      .sort((a, b) => a.field.localeCompare(b.field)),
  );
}

/** The project's saved views, by name. */
export function useProjectViews(project: MaybeRefOrGetter<Project | undefined>) {
  const views = useRecords<SavedView>('view');
  return computed(() => {
    const id = toValue(project)?.id;
    if (!id) return [];
    return views.value
      .filter((view) => view.scope?.kind === 'project' && view.scope.id === id)
      .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  });
}

/**
 * The view open on a project page, from the URL's `view`; whether the bar can show its filter;
 * and whether the bar's filters or order now differ from what the view saved.
 */
/** The custom fields that apply to the project's items, by property (`field:<key>`). */
export function useProjectFields(project: MaybeRefOrGetter<Project | undefined>) {
  const fields = useRecords<Field & LocalRecord>('field');
  return computed(() => {
    const id = toValue(project)?.id;
    return new Map<FieldProperty, Field>(
      id ? applicableFields(fields.value, id).map((f) => [`field:${f.key}` as const, f]) : [],
    );
  });
}

/** Custom field types that items can be grouped by. */
export const GROUPABLE_TYPES = new Set(['select', 'multi_select', 'actor']);

/**
 * The custom fields a project's items can be grouped by, by lane (`field:<key>`). A grouping by
 * any other key shows ungrouped (specs/views.md).
 */
export function useGroupableFields(project: MaybeRefOrGetter<Project | undefined>) {
  const fields = useRecords<Field & LocalRecord>('field');
  return computed(() => {
    const id = toValue(project)?.id;
    return new Map<Lane, Field>(
      id
        ? applicableFields(fields.value, id)
            .filter((f) => GROUPABLE_TYPES.has(f.type))
            .map((f) => [`field:${f.key}` as Lane, f])
        : [],
    );
  });
}

/** The types of the custom fields that apply to the project's items, by key. */
export function useFieldTypes(project: MaybeRefOrGetter<Project | undefined>) {
  const fields = useRecords<Field & LocalRecord>('field');
  return computed(() => {
    const id = toValue(project)?.id;
    return new Map(id ? applicableFields(fields.value, id).map((f) => [f.key, f.type]) : []);
  });
}

export function useOpenView(project: MaybeRefOrGetter<Project | undefined>) {
  const route = useRoute();
  const fieldTypes = useFieldTypes(project);
  const views = useProjectViews(project);
  const view = computed(() => {
    const id = first(route.query, 'view');
    return id ? views.value.find((v) => v.id === id) : undefined;
  });
  const shown = computed(() => (view.value ? queryFromFilter(view.value.filter) : undefined));
  const representable = computed(() => shown.value !== undefined);
  const modified = computed(() => {
    if (!view.value || !shown.value) return false;
    return (
      canonical(filterFromQuery(shown.value, fieldTypes.value)) !==
        canonical(filterFromQuery(route.query, fieldTypes.value)) ||
      sortFromOrder(view.value.order_by) !== sortFromOrder(orderFromQuery(route.query)) ||
      (view.value.layout === 'board' &&
        (asLane(view.value.sub_group_by) !== lanesFromQuery(route.query) ||
          showFromProperties(view.value.properties ?? [], 'board') !==
            showFromProperties(listPropertiesFromQuery(route.query, 'board'), 'board'))) ||
      (view.value.layout === 'list' &&
        (asLane(view.value.group_by) !== groupFromQuery(route.query) ||
          showFromProperties(view.value.properties ?? []) !==
            showFromProperties(listPropertiesFromQuery(route.query)))) ||
      (view.value.layout === 'table' &&
        (hideFromColumns(view.value.properties ?? []) !==
          hideFromColumns(tableColumnsFromQuery(route.query)) ||
          fieldProperties(view.value.properties ?? []).join(',') !==
            tableFieldColumnsFromQuery(route.query).join(',')))
    );
  });
  return { view, views, representable, modified };
}

/**
 * Matches items against the open view's own filter when the bar cannot show it. Views the bar
 * can show are matched through their URL parameters instead, so this then matches everything.
 */
export function useViewFilter(project: MaybeRefOrGetter<Project | undefined>) {
  const { view, representable } = useOpenView(project);
  const account = useAccount();
  const statuses = useRecords<Status>('status');
  const projects = useRecords<Project>('project');
  const parsed = computed<FilterNode | null | undefined>(() => {
    if (!view.value || representable.value) return undefined;
    const now = new Date();
    try {
      return parseFilter(view.value.filter, {
        today: localToday(),
        now,
        me: account?.account.actorId ?? '',
      });
    } catch {
      // A view the server accepted is valid; one this client can't read shows nothing.
      return null;
    }
  });
  const context = computed<FilterContext>(() => {
    const category = new Map(statuses.value.map((s) => [s.id, s.category]));
    const team = new Map(projects.value.map((p) => [p.id, p.team_id ?? null]));
    return {
      statusCategory: (id) => category.get(id),
      projectTeam: (id) => team.get(id) ?? null,
    };
  });
  return (item: Item): boolean => {
    const node = parsed.value;
    if (node === undefined) return true;
    if (node === null) return false;
    return matchesFilter(
      node,
      {
        id: item.id,
        project_id: item.project_id,
        number: item.number ?? 0,
        rank: item.rank ?? '',
        status_id: item.status_id,
        priority: item.priority ?? 0,
        assignee_actor_id: item.assignee_actor_id ?? null,
        created_by: item.created_by_actor_id ?? '',
        label_ids: item.label_ids ?? [],
        cycle_id: item.cycle_id ?? null,
        release_id: item.release_id ?? null,
        parent_item_id: item.parent_item_id ?? null,
        start_on: item.start_on ?? null,
        due_on: item.due_on ?? null,
        estimate: item.estimate ?? null,
        created_at: item.created_at ?? '',
        updated_at: item.updated_at ?? '',
        status_changed_at: item.status_changed_at ?? null,
        confidential: Boolean((item as { confidential?: boolean }).confidential),
        custom_fields: (item.custom_fields ?? null) as never,
      },
      context.value,
    );
  };
}
