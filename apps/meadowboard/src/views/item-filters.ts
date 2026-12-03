import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import type { Item, Project } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';

/** The cycle filter value for items in no cycle. */
export const NO_CYCLE = 'none';

/** The assignee filter value for unassigned items. */
export const UNASSIGNED = 'none';

/** The query parameters that the list and the board share when switching between them. */
export const SHARED_FILTERS = ['q', 'cycle', 'label', 'priority', 'assignee'] as const;

/** Priorities in the order the filter offers them: most urgent first, "no priority" last. */
export const PRIORITY_OPTIONS = ['1', '2', '3', '4', '0'] as const;

/**
 * The search, cycle, label, priority and assignee filters of a project's items. They live in
 * the URL (`q`, `cycle`, `label`, `priority`, `assignee`), so a filtered view can be
 * bookmarked and shared.
 */
export function useItemFilters(project: MaybeRefOrGetter<Project | undefined>) {
  const route = useRoute();
  const router = useRouter();
  const i18n = useI18n();

  const queryValue = (name: string) => {
    const value = route.query[name];
    return typeof value === 'string' ? value : '';
  };
  function setQuery(name: string, value: string) {
    void router.replace({ query: { ...route.query, [name]: value || undefined } });
  }

  const search = computed({ get: () => queryValue('q'), set: (v) => setQuery('q', v) });
  const cycleFilter = computed({
    get: () => queryValue('cycle'),
    set: (v) => setQuery('cycle', v),
  });
  const cycles = useProjectCycles(() => toValue(project)?.id);
  const labelFilter = computed({
    get: () => queryValue('label'),
    set: (v) => setQuery('label', v),
  });
  const { byProject } = useItemLabels();
  const labels = computed(() => byProject(toValue(project)?.id));
  const priorityFilter = computed({
    get: () => queryValue('priority'),
    set: (v) => setQuery('priority', v),
  });
  const assigneeFilter = computed({
    get: () => queryValue('assignee'),
    set: (v) => setQuery('assignee', v),
  });
  const { groups: assigneeGroups, byId: actorById } = useActorGroups();

  /** Whether the item matches the search (title or exact id) and every other filter. */
  function matches(item: Item): boolean {
    const cycle = cycleFilter.value;
    if (cycle === NO_CYCLE ? item.cycle_id : cycle && item.cycle_id !== cycle) return false;
    if (labelFilter.value && !(item.label_ids ?? []).includes(labelFilter.value)) return false;
    if (priorityFilter.value && String(item.priority ?? 0) !== priorityFilter.value) return false;
    const assignee = assigneeFilter.value;
    if (
      assignee === UNASSIGNED
        ? item.assignee_actor_id
        : assignee && item.assignee_actor_id !== assignee
    ) {
      return false;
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

  /**
   * Removes these filters and any `extra` ones (such as the list's status) from the URL,
   * keeping the rest (such as the sort order).
   */
  function clearFilters(extra: readonly string[] = []) {
    const query = { ...route.query };
    for (const name of [...SHARED_FILTERS, ...extra]) delete query[name];
    void router.replace({ query });
  }

  const filtering = computed(
    () =>
      search.value.trim() !== '' ||
      cycleFilter.value !== '' ||
      labelFilter.value !== '' ||
      priorityFilter.value !== '' ||
      assigneeFilter.value !== '',
  );

  return {
    queryValue,
    setQuery,
    search,
    cycleFilter,
    cycles,
    labelFilter,
    labels,
    priorityFilter,
    assigneeFilter,
    assigneeGroups,
    actorById,
    matches,
    filtering,
    clearFilters,
  };
}
