import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import type { I18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { useRecords, type Cycle } from '../workspace/index.ts';

/** The cycles of a project, earliest first, then by name. */
export function useProjectCycles(projectId: MaybeRefOrGetter<string | undefined>) {
  const cycles = useRecords<Cycle>('cycle');
  return computed(() =>
    cycles.value
      .filter((c) => c.project_id === toValue(projectId))
      .toSorted(
        (a, b) =>
          a.starts_on.localeCompare(b.starts_on) ||
          a.ends_on.localeCompare(b.ends_on) ||
          a.name.localeCompare(b.name),
      ),
  );
}

/**
 * Formats a cycle's dates as a range ("1–14 Dec 2026"). The dates have no time zone, so they
 * are read and formatted as UTC to keep the same calendar days everywhere.
 */
export function cycleDates(i18n: I18n, cycle: Cycle): string {
  const format = new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const start = Date.parse(cycle.starts_on);
  const end = Date.parse(cycle.ends_on);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return i18n.t('cycles.rawDates', { start: cycle.starts_on, end: cycle.ends_on });
  }
  return format.formatRange(start, end);
}
