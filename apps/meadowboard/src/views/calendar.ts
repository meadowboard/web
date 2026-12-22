/**
 * Month arithmetic for the calendar layout (`specs/views.md`, Calendar). Months are `YYYY-MM`
 * strings and days `YYYY-MM-DD`, handled as UTC dates like the timeline's, so they never shift
 * between time zones.
 */
import { addDays, startOfWeek } from './timeline.ts';

export const isMonth = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** The month that holds `day`. */
export const monthOf = (day: string): string => day.slice(0, 7);

/** The month `months` after `month` (before it when negative). */
export function addMonths(month: string, months: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const total = year * 12 + (index - 1) + months;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * The weeks a month grid shows: whole weeks starting on `firstDay` (1 Monday … 7 Sunday), from
 * the week that holds the month's first day to the one that holds its last.
 */
export function monthWeeks(month: string, firstDay = 1): string[][] {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[][] = [];
  for (let start = startOfWeek(first, firstDay); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  }
  return weeks;
}
