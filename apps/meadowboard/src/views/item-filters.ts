import type { LocalRecord } from '@meadowboard/sync-core';
import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Field } from '../connection/config.ts';
import { applicableFields } from '../fields/item-fields.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Item, type Project } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';
import { useViewFilter } from './saved-views.ts';
import { useMinuteClock } from './status-age.ts';

/** The cycle filter value for items in no cycle. */
export const NO_CYCLE = 'none';

/** The assignee filter value for unassigned items. */
export const UNASSIGNED = 'none';

/** Fields that filter by a list of values, in the order the Filter menu offers them. */
export const LIST_FIELDS = ['status', 'assignee', 'priority', 'label', 'cycle', 'waiting'] as const;
export type ListField = (typeof LIST_FIELDS)[number];

/** The query parameters that the list and the board share when switching between them. */
export const SHARED_FILTERS = ['q', 'cycle', 'label', 'priority', 'assignee', 'waiting'] as const;

/** A custom field's filter: `field:<key>`, kept in the URL as `f.<key>`. */
export type FieldFilter = `field:${string}`;
export type FilterField = ListField | FieldFilter;

/** The value of a custom field filter for items without a value. */
export const NOT_SET = 'none';

/** Custom field types the filter bar offers: those with a fixed set of values. */
export const FILTERABLE_TYPES = new Set(['select', 'multi_select', 'actor', 'checkbox']);

export const isFieldFilter = (field: string): field is FieldFilter => field.startsWith('field:');
/** The URL parameter of a filter field. */
export const filterParam = (field: FilterField) =>
  isFieldFilter(field) ? `f.${field.slice('field:'.length)}` : field;
/** Whether a URL parameter is a custom field filter's. */
export const isFieldParam = (name: string) => name.startsWith('f.') && name.length > 2;

/**
 * Whether an item's custom field value is one of `wanted`: an option or actor id, `none` for no
 * value, or for a checkbox `true` or `false` (no value counts as false). A multiple choice
 * matches when it has any of the options.
 */
export function fieldValueMatches(field: Field, value: unknown, wanted: readonly string[]) {
  if (field.type === 'checkbox') return wanted.includes(value === true ? 'true' : 'false');
  const ids = (Array.isArray(value) ? value : value == null || value === '' ? [] : [value]).map(
    String,
  );
  if (ids.length === 0) return wanted.includes(NOT_SET);
  return ids.some((id) => wanted.includes(id));
}

/**
 * The time in status filter's choices, in days: items that have been in their status for longer.
 * One is chosen at a time; with several in the URL, the shortest applies.
 */
export const WAITING_OPTIONS = ['1', '3', '7', '14', '30'] as const;

/** Whether an item has been in its status for longer than any of `days`, at `now`. */
export function waitedLongerThan(
  item: Pick<Item, 'status_changed_at' | 'created_at'>,
  days: readonly string[],
  now: number,
): boolean {
  // Items synced before the server recorded the time count from their creation.
  const since = Date.parse(item.status_changed_at ?? item.created_at ?? '');
  if (Number.isNaN(since)) return false;
  return days.some((d) => {
    const n = Number(d);
    return Number.isInteger(n) && n > 0 && since < now - n * 86_400_000;
  });
}

/** Priorities in the order the filter offers them: most urgent first, "no priority" last. */
export const PRIORITY_OPTIONS = ['1', '2', '3', '4', '0'] as const;

/**
 * The filters of a project's items. They live in the URL, so a filtered view can be bookmarked
 * and shared: `q` is the title text, and `status`, `assignee`, `priority`, `label` and `cycle`
 * each hold a comma-separated list of ids; `waiting` holds a number of days. An item matches a list when it has any of its values.
 * The status filter only applies where `withStatus` is set (the list); the board shows every
 * status as a column.
 */
export function useItemFilters(
  project: MaybeRefOrGetter<Project | undefined>,
  { withStatus = false }: { withStatus?: boolean } = {},
) {
  const route = useRoute();
  const router = useRouter();
  const i18n = useI18n();

  const queryValue = (name: string) => {
    const value = route.query[name];
    return typeof value === 'string' ? value : '';
  };
  function setQuery(name: string, value: string) {
    return router.replace({ query: { ...route.query, [name]: value || undefined } });
  }

  const allFields = useRecords<Field & LocalRecord>('field');
  /** The project's custom fields the bar can filter by, by filter field. */
  const customFields = computed(() => {
    const id = toValue(project)?.id;
    if (!id) return new Map<FieldFilter, Field>();
    return new Map(
      applicableFields(allFields.value, id)
        .filter((f) => FILTERABLE_TYPES.has(f.type))
        .map((f) => [`field:${f.key}` as FieldFilter, f]),
    );
  });
  /** Field filters in the URL whose field doesn't apply here any more: they match nothing set. */
  const strayFields = computed(() =>
    Object.keys(route.query)
      .filter(isFieldParam)
      .map((name) => `field:${name.slice(2)}` as FieldFilter)
      .filter((field) => !customFields.value.has(field)),
  );

  /** The fields this view filters by: the built-in ones, then the custom ones. */
  const fields = computed<readonly FilterField[]>(() => [
    ...(withStatus ? LIST_FIELDS : LIST_FIELDS.filter((field) => field !== 'status')),
    ...customFields.value.keys(),
  ]);

  /** The values of a filter field, from the URL. */
  function values(field: FilterField): string[] {
    return queryValue(filterParam(field))
      .split(',')
      .filter((value) => value !== '');
  }
  function setValues(field: FilterField, next: readonly string[]) {
    return setQuery(filterParam(field), [...new Set(next)].join(','));
  }

  const customValue = (item: Item, field: Field) =>
    (item.custom_fields as Record<string, Record<string, unknown>> | undefined)?.workspace?.[
      field.key
    ];

  const search = computed({ get: () => queryValue('q'), set: (v) => void setQuery('q', v) });
  const cycles = useProjectCycles(() => toValue(project)?.id);
  const { byProject } = useItemLabels();
  const labels = computed(() => byProject(toValue(project)?.id));
  const { groups: assigneeGroups, byId: actorById } = useActorGroups();
  // A saved view whose filter the bar cannot show still filters by it.
  const viewMatches = useViewFilter(project);
  const now = useMinuteClock();

  /** Whether the item matches the title text (or its exact id) and every list filter. */
  function matches(item: Item): boolean {
    if (!viewMatches(item)) return false;
    for (const field of [...fields.value, ...strayFields.value]) {
      const wanted = values(field);
      if (wanted.length === 0) continue;
      if (isFieldFilter(field)) {
        const definition = customFields.value.get(field);
        // A field that no longer applies has no value on any item (specs/filters.md).
        const ok = definition
          ? fieldValueMatches(definition, customValue(item, definition), wanted)
          : wanted.includes(NOT_SET);
        if (!ok) return false;
        continue;
      }
      const ok =
        field === 'status'
          ? wanted.includes(item.status_id)
          : field === 'priority'
            ? wanted.includes(String(item.priority ?? 0))
            : field === 'label'
              ? (item.label_ids ?? []).some((id) => wanted.includes(id))
              : field === 'cycle'
                ? wanted.includes(item.cycle_id ?? NO_CYCLE)
                : field === 'waiting'
                  ? waitedLongerThan(item, wanted, now.value)
                  : wanted.includes(item.assignee_actor_id ?? UNASSIGNED);
      if (!ok) return false;
    }
    const locale = i18n.locale.value;
    const needle = search.value.trim().toLocaleLowerCase(locale);
    if (!needle) return true;
    const key = toValue(project)?.key;
    const id = item.number != null ? `${key}-${item.number}` : '';
    return (
      item.title.toLocaleLowerCase(locale).includes(needle) ||
      id.toLocaleLowerCase(locale) === needle
    );
  }

  /** Removes every filter of this view from the URL, keeping the rest (such as the order). */
  function clearFilters() {
    const query = { ...route.query };
    for (const name of ['q', ...fields.value.map(filterParam)]) delete query[name];
    for (const name of Object.keys(query)) if (isFieldParam(name)) delete query[name];
    return router.replace({ query });
  }

  const filtering = computed(
    () =>
      search.value.trim() !== '' ||
      [...fields.value, ...strayFields.value].some((field) => values(field).length > 0),
  );

  return {
    queryValue,
    setQuery,
    fields,
    values,
    setValues,
    search,
    cycles,
    labels,
    assigneeGroups,
    actorById,
    customFields,
    matches,
    filtering,
    clearFilters,
  };
}
