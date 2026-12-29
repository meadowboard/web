import { addDays } from '../connection/insights.ts';
import type { TimesheetRow } from '../connection/timesheet.ts';
import { startOfWeek } from './timeline.ts';

export type TimesheetPeriod = 'week' | 'month';

/** One column of the timesheet: a day, or in a month the days of one calendar week. */
export interface TimesheetColumn {
  from: string;
  to: string;
}

/** The first and last day of the week or month that holds `day`. */
export function periodAround(
  period: TimesheetPeriod,
  day: string,
  firstDay: number,
): { from: string; to: string } {
  if (period === 'week') {
    const from = startOfWeek(day, firstDay);
    return { from, to: addDays(from, 6) };
  }
  const from = `${day.slice(0, 7)}-01`;
  // 31 days after the first is always in the next month.
  const next = `${addDays(from, 31).slice(0, 7)}-01`;
  return { from, to: addDays(next, -1) };
}

/** A week in days, a month in its calendar weeks, cut off at the month's ends. */
export function timesheetColumns(
  period: TimesheetPeriod,
  range: { from: string; to: string },
  firstDay: number,
): TimesheetColumn[] {
  const columns: TimesheetColumn[] = [];
  for (let from = range.from; from <= range.to;) {
    const end = period === 'week' ? from : addDays(startOfWeek(from, firstDay), 6);
    const to = end < range.to ? end : range.to;
    columns.push({ from, to });
    from = addDays(to, 1);
  }
  return columns;
}

/** The minutes of each column, summed over `rows`. */
export function columnMinutes(
  rows: readonly TimesheetRow[],
  columns: readonly TimesheetColumn[],
): number[] {
  return columns.map((column) =>
    rows
      .flatMap((row) => row.days)
      .filter((day) => day.date >= column.from && day.date <= column.to)
      .reduce((sum, day) => sum + day.minutes, 0),
  );
}

/** Minutes as hours and minutes the way a clock writes them, such as 1:05. */
export function clockMinutes(minutes: number, locale: string): string {
  const hours = new Intl.NumberFormat(locale).format(Math.floor(minutes / 60));
  const rest = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(minutes % 60);
  return `${hours}:${rest}`;
}

/** Minutes as decimal hours for a spreadsheet, such as 1.25. */
export const csvHours = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100);
