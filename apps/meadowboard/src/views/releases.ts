import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import type { I18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { useRecords, type Release } from '../workspace/index.ts';

/** Earlier calendar dates first; releases without a date go last. */
function byDate(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b);
}

/**
 * A project's releases in two groups. Unreleased ones come by target date, the soonest
 * first. Released ones come newest first.
 */
export function useProjectReleases(projectId: MaybeRefOrGetter<string | undefined>) {
  const releases = useRecords<Release>('release');
  return computed(() => {
    const own = releases.value.filter((r) => r.project_id === toValue(projectId));
    return {
      unreleased: own
        .filter((r) => !r.released_at)
        .toSorted(
          (a, b) =>
            byDate(a.target_on, b.target_on) ||
            byDate(a.starts_on, b.starts_on) ||
            a.name.localeCompare(b.name),
        ),
      released: own
        .filter((r) => r.released_at)
        .toSorted((a, b) => String(b.released_at).localeCompare(String(a.released_at))),
    };
  });
}

/** Today's local calendar date as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Whether an unreleased release's target day has passed. */
export function isOverdue(release: Release, today = localToday()): boolean {
  return !release.released_at && release.target_on !== null && release.target_on < today;
}

/**
 * Formats a calendar date ("Dec 20, 2026"). Dates have no time zone, so they are read and
 * formatted as UTC to keep the same day everywhere.
 */
export function formatDay(i18n: I18n, day: string): string {
  const time = Date.parse(day);
  if (Number.isNaN(time)) return day;
  return new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(time);
}

/** Formats the moment a release shipped, as a date in the viewer's time zone. */
export function formatShipped(i18n: I18n, at: string): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return at;
  return new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    dateStyle: 'medium',
  }).format(time);
}
