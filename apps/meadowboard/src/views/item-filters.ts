import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import type { Item, Project } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';
import { useViewFilter } from './saved-views.ts';

/** The cycle filter value for items in no cycle. */
export const NO_CYCLE = 'none';

/** The assignee filter value for unassigned items. */
export const UNASSIGNED = 'none';

/** Fields that filter by a list of values, in the order the Filter menu offers them. */
export const LIST_FIELDS = ['status', 'assignee', 'priority', 'label', 'cycle'] as const;
export type ListField = (typeof LIST_FIELDS)[number];

/** The query parameters that the list and the board share when switching between them. */
export const SHARED_FILTERS = ['q', 'cycle', 'label', 'priority', 'assignee'] as const;

/** Priorities in the order the filter offers them: most urgent first, "no priority" last. */
export const PRIORITY_OPTIONS = ['1', '2', '3', '4', '0'] as const;

/**
 * The filters of a project's items. They live in the URL, so a filtered view can be bookmarked
 * and shared: `q` is the title text, and `status`, `assignee`, `priority`, `label` and `cycle`
 * each hold a comma-separated list of ids. An item matches a list when it has any of its values.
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

  /** The fields this view filters by. */
  const fields = computed<readonly ListField[]>(() =>
    withStatus ? LIST_FIELDS : LIST_FIELDS.filter((field) => field !== 'status'),
  );

  /** The values of a list field, from the URL. */
  function values(field: ListField): string[] {
    return queryValue(field)
      .split(',')
      .filter((value) => value !== '');
  }
  function setValues(field: ListField, next: readonly string[]) {
    return setQuery(field, [...new Set(next)].join(','));
  }

  const search = computed({ get: () => queryValue('q'), set: (v) => void setQuery('q', v) });
  const cycles = useProjectCycles(() => toValue(project)?.id);
  const { byProject } = useItemLabels();
  const labels = computed(() => byProject(toValue(project)?.id));
  const { groups: assigneeGroups, byId: actorById } = useActorGroups();
  // A saved view whose filter the bar cannot show still filters by it.
  const viewMatches = useViewFilter(project);

  /** Whether the item matches the title text (or its exact id) and every list filter. */
  function matches(item: Item): boolean {
    if (!viewMatches(item)) return false;
    for (const field of fields.value) {
      const wanted = values(field);
      if (wanted.length === 0) continue;
      const ok =
        field === 'status'
          ? wanted.includes(item.status_id)
          : field === 'priority'
            ? wanted.includes(String(item.priority ?? 0))
            : field === 'label'
              ? (item.label_ids ?? []).some((id) => wanted.includes(id))
              : field === 'cycle'
                ? wanted.includes(item.cycle_id ?? NO_CYCLE)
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
    for (const name of ['q', ...fields.value]) delete query[name];
    return router.replace({ query });
  }

  const filtering = computed(
    () => search.value.trim() !== '' || fields.value.some((field) => values(field).length > 0),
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
    matches,
    filtering,
    clearFilters,
  };
}
