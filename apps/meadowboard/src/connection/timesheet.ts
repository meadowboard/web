import { call } from './http.ts';
import { readAll } from './members.ts';
import type { Worklog } from './worklogs.ts';

/** One person's (or agent's) time in one project (specs/time-tracking.md, Timesheets). */
export interface TimesheetRow {
  spent_by_actor_id: string;
  project_id: string;
  total_minutes: number;
  /** Only the days that have time. */
  days: { date: string; minutes: number }[];
}

export interface Timesheet {
  from: string;
  to: string;
  total_minutes: number;
  rows: TimesheetRow[];
}

export interface TimesheetEntry {
  worklog: Worklog;
  project_id: string;
  item_ref: string;
  item_title: string;
}

export interface TimesheetQuery {
  from: string;
  to: string;
  projectId?: string;
  spentBy?: string;
}

const params = (query: TimesheetQuery): Record<string, string> => ({
  from: query.from,
  to: query.to,
  ...(query.projectId ? { project_id: query.projectId } : {}),
  ...(query.spentBy ? { spent_by: query.spentBy } : {}),
});

/** The timesheet, or undefined when the server can't be reached or has none. */
export async function readTimesheet(
  query: TimesheetQuery,
  fetchFn: typeof fetch = fetch,
): Promise<Timesheet | undefined> {
  const search = new URLSearchParams(params(query));
  const answer = await call<Timesheet>('GET', `/timesheet?${search}`, undefined, fetchFn);
  return answer.kind === 'ok' && Array.isArray(answer.value?.rows) ? answer.value : undefined;
}

/** One page of the worklogs behind the timesheet, latest day first. */
export async function readTimesheetEntries(
  query: TimesheetQuery,
  cursor?: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ entries: TimesheetEntry[]; nextCursor: string | null } | undefined> {
  const search = new URLSearchParams({ ...params(query), limit: '25' });
  if (cursor) search.set('cursor', cursor);
  const answer = await call<{ entries: TimesheetEntry[]; next_cursor: string | null }>(
    'GET',
    `/timesheet/entries?${search}`,
    undefined,
    fetchFn,
  );
  return answer.kind === 'ok' && Array.isArray(answer.value?.entries)
    ? { entries: answer.value.entries, nextCursor: answer.value.next_cursor ?? null }
    : undefined;
}

/** Every worklog behind the timesheet, for an export. */
export async function readAllTimesheetEntries(
  query: TimesheetQuery,
  fetchFn: typeof fetch = fetch,
): Promise<TimesheetEntry[] | undefined> {
  const all = await readAll<TimesheetEntry>(
    '/timesheet/entries',
    'entries',
    fetchFn,
    params(query),
  );
  return all === 'forbidden' ? undefined : all;
}
