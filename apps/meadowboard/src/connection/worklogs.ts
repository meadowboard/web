import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { API_BASE } from './server.ts';

/** Time an actor spent on an item on one day (specs/mutations/logWork.md). */
export interface Worklog {
  id: string;
  item_id: string;
  actor_id: string;
  on_behalf_of_actor_id: string | null;
  /** Whose time it is: the actor, or the person they work for. Older servers leave it out. */
  spent_by_actor_id?: string;
  minutes: number;
  spent_on: string;
  note: string;
  created_at: string;
}

export type WorklogPage = { worklogs: Worklog[]; totalMinutes: number; nextCursor: string | null };

function isWorklog(value: unknown): value is Worklog {
  const worklog = value as Partial<Worklog> | null;
  return (
    typeof worklog?.id === 'string' &&
    typeof worklog.actor_id === 'string' &&
    typeof worklog.minutes === 'number' &&
    typeof worklog.spent_on === 'string'
  );
}

/**
 * One page of an item's worklogs, the latest day first, with the item's total. Worklogs are not
 * synced, so they are read from the server. `undefined` when it can't be reached.
 */
export async function readWorklogs(
  itemId: string,
  cursor?: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<WorklogPage | undefined> {
  const query = new URLSearchParams({ limit: '50' });
  if (cursor) query.set('cursor', cursor);
  try {
    const response = await fetchFn(
      `${API_BASE}/items/${encodeURIComponent(itemId)}/worklogs?${query}`,
      { credentials: 'same-origin', headers: { accept: 'application/json' } },
    );
    if (!response.ok) return undefined;
    const body = (await response.json()) as {
      worklogs?: unknown;
      total_minutes?: unknown;
      next_cursor?: unknown;
    };
    if (!Array.isArray(body.worklogs)) return undefined;
    return {
      worklogs: body.worklogs.filter(isWorklog).map((w) => ({ ...w, note: w.note ?? '' })),
      totalMinutes: typeof body.total_minutes === 'number' ? body.total_minutes : 0,
      nextCursor: typeof body.next_cursor === 'string' ? body.next_cursor : null,
    };
  } catch {
    return undefined;
  }
}

export function logWork(
  itemId: string,
  entry: { minutes: number; spentOn: string; note: string },
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> {
  return submitDirect(
    'logWork',
    {
      worklog_id: uuidv7(),
      item_id: itemId,
      minutes: entry.minutes,
      spent_on: entry.spentOn,
      ...(entry.note ? { note: entry.note } : {}),
    },
    fetchFn,
  );
}

export const deleteWorklog = (worklogId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('deleteWorklog', { worklog_id: worklogId }, fetchFn);
