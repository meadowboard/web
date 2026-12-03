import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import type { Item, Project } from '../workspace/index.ts';
import { useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';

/** The cycle filter value for items in no cycle. */
export const NO_CYCLE = 'none';

/** The query parameters that the list and the board share when switching between them. */
export const SHARED_FILTERS = ['q', 'cycle', 'label'] as const;

/**
 * The search, cycle and label filters of a project's items. They live in the URL (`q`,
 * `cycle`, `label`),
 * so a filtered view can be bookmarked and shared.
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

  /** Whether the item matches the search (title or exact id) and the cycle filter. */
  function matches(item: Item): boolean {
    const cycle = cycleFilter.value;
    if (cycle === NO_CYCLE ? item.cycle_id : cycle && item.cycle_id !== cycle) return false;
    if (labelFilter.value && !(item.label_ids ?? []).includes(labelFilter.value)) return false;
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

  const filtering = computed(
    () => search.value.trim() !== '' || cycleFilter.value !== '' || labelFilter.value !== '',
  );

  return {
    queryValue,
    setQuery,
    search,
    cycleFilter,
    cycles,
    labelFilter,
    labels,
    matches,
    filtering,
  };
}
