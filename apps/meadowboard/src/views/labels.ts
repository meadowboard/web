import { computed, type ComputedRef } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { useRecords, type Item, type Label } from '../workspace/index.ts';

/** Labels by id, and a function giving an item's labels sorted by name for the current locale. */
export function useItemLabels(): {
  byProject: (projectId: string | undefined) => Label[];
  ofItem: (item: Item) => Label[];
  labels: ComputedRef<Label[]>;
} {
  const { locale } = useI18n();
  const labels = useRecords<Label>('label');
  const collator = computed(() => new Intl.Collator(formattingLocale(locale.value)));
  const byId = computed(() => new Map(labels.value.map((label) => [label.id, label])));
  const sort = (list: Label[]) => list.toSorted((a, b) => collator.value.compare(a.name, b.name));
  return {
    labels,
    byProject: (projectId) => sort(labels.value.filter((label) => label.project_id === projectId)),
    ofItem: (item) =>
      sort(
        (item.label_ids ?? [])
          .map((id) => byId.value.get(id))
          .filter((label): label is Label => label !== undefined),
      ),
  };
}
