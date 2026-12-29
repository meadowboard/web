import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { call } from './http.ts';

/** The person's running timer (specs/time-tracking.md). They have at most one. */
export interface WorkTimer {
  item_id: string;
  /** When the server started it, as an ISO 8601 time. */
  started_at: string;
}

/** The running timer, `null` for none, or `undefined` when the server can't say. */
export async function readTimer(
  fetchFn: typeof fetch = fetch,
): Promise<WorkTimer | null | undefined> {
  const answer = await call<{ timer?: WorkTimer | null }>('GET', '/timer', undefined, fetchFn);
  if (answer.kind !== 'ok') return undefined;
  const timer = answer.value?.timer;
  if (timer === null) return null;
  return typeof timer?.item_id === 'string' && !Number.isNaN(Date.parse(timer.started_at))
    ? timer
    : undefined;
}

export const startTimer = (itemId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('startTimer', { item_id: itemId }, fetchFn);

/** Stops the timer and logs its time; `worklogId` names the worklog, so it can be undone. */
export async function stopTimer(
  itemId: string,
  entry: { spentOn: string; note: string },
  fetchFn: typeof fetch = fetch,
): Promise<{ worklogId: string; result: SubmitResult }> {
  const worklogId = uuidv7();
  const result = await submitDirect(
    'stopTimer',
    {
      item_id: itemId,
      worklog_id: worklogId,
      spent_on: entry.spentOn,
      ...(entry.note ? { note: entry.note } : {}),
    },
    fetchFn,
  );
  return { worklogId, result };
}

export const discardTimer = (itemId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('discardTimer', { item_id: itemId }, fetchFn);
