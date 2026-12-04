/**
 * Calendar-day arithmetic for the timeline. Days are `YYYY-MM-DD` strings with no time zone, so
 * they are handled as UTC midnights and never shift between zones.
 */

const DAY_MS = 86_400_000;

export const isDay = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value));

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** ISO weekday, 1 (Monday) to 7 (Sunday). */
export function weekday(day: string): number {
  return new Date(Date.parse(day)).getUTCDay() || 7;
}

/** The first day of the week that holds `day`, for a week starting on `firstDay` (1–7). */
export function startOfWeek(day: string, firstDay = 1): string {
  return addDays(day, -((weekday(day) - firstDay + 7) % 7));
}

/** The locale's first day of the week (1 Monday … 7 Sunday), Monday when the browser can't say. */
export function firstDayOfWeek(locale: string): number {
  try {
    const info = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    return info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay ?? 1;
  } catch {
    return 1;
  }
}

/** Where an item sits on the timeline, in day columns counted from the window's first day. */
export interface Placement {
  /** First column (0-based) and how many columns the bar covers, clipped to the window. */
  column: number;
  span: number;
  /** Whether the bar continues before or after the window. */
  startsBefore: boolean;
  endsAfter: boolean;
  /** Only one day is known: a start without a due day or the other way round. */
  kind: 'range' | 'start' | 'due';
}

/**
 * Places an item with a start and/or due day in a window of `length` days from `from`.
 * Undefined when it has neither day, or lies wholly outside the window.
 */
export function place(
  start: string | null | undefined,
  due: string | null | undefined,
  from: string,
  length: number,
): Placement | undefined {
  const first = isDay(start) ? start : isDay(due) ? due : undefined;
  const last = isDay(due) ? due : first;
  if (!first || !last) return undefined;
  const kind = isDay(start) && isDay(due) ? 'range' : isDay(start) ? 'start' : 'due';
  const begin = daysBetween(from, first);
  const end = daysBetween(from, last);
  if (end < 0 || begin >= length) return undefined;
  const column = Math.max(begin, 0);
  return {
    column,
    span: Math.min(end, length - 1) - column + 1,
    startsBefore: begin < 0,
    endsAfter: end >= length,
    kind,
  };
}
