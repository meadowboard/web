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

/** The ids of the labels that are groups: those other labels are in. */
export function groupIds(labels: readonly Label[]): Set<string> {
  return new Set(labels.flatMap((label) => (label.parent_label_id ? [label.parent_label_id] : [])));
}

/**
 * The labels an item can carry, in the order pickers offer them: labels outside any group first,
 * then each group's labels under the group's name. Groups themselves are never offered. Both
 * lists are expected to be sorted already.
 */
export function pickableLabels(labels: readonly Label[]): { label: Label; group?: Label }[] {
  const groups = groupIds(labels);
  const byId = new Map(labels.map((label) => [label.id, label]));
  const loose = labels.filter(
    (label) => !groups.has(label.id) && !(label.parent_label_id && byId.has(label.parent_label_id)),
  );
  const grouped = labels
    .filter((label) => groups.has(label.id))
    .flatMap((group) =>
      labels
        .filter((label) => label.parent_label_id === group.id)
        .map((label) => ({ label, group })),
    );
  return [...loose.map((label) => ({ label })), ...grouped];
}

/**
 * The label ids after `added` is chosen: an item carries at most one label of a group, so the
 * other labels of its group are dropped, as the server does.
 */
export function chooseLabel(
  labels: readonly Label[],
  ids: readonly string[],
  added: string,
): string[] {
  const group = labels.find((label) => label.id === added)?.parent_label_id;
  const kept = group
    ? ids.filter((id) => id === added || labels.find((l) => l.id === id)?.parent_label_id !== group)
    : [...ids];
  return kept.includes(added) ? kept : [...kept, added];
}
