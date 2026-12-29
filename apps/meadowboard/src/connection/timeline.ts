import { API_BASE } from './server.ts';

/** One event of an item's timeline (the `Event` schema); only the fields the page reads. */
export interface TimelineEvent {
  id: string;
  type: string;
  occurred_at: string;
  actor: { id: string; kind: string };
  on_behalf_of?: { id: string; kind: string };
  imported?: boolean;
  /** When the event's text was erased (`specs/erasure.md`). */
  erased_at?: string;
  payload: Record<string, unknown>;
}

export interface TimelinePage {
  events: TimelineEvent[];
  next_cursor: string | null;
}

/**
 * A page of an item's timeline, newest first (`getItemTimeline`). The timeline is not synced, so
 * it is read when the item page asks. `undefined` when the server can't be reached or refuses.
 */
export async function readTimeline(
  itemId: string,
  cursor: string | null = null,
  fetchFn: typeof fetch = fetch,
): Promise<TimelinePage | undefined> {
  const query = new URLSearchParams({ limit: '20' });
  if (cursor) query.set('cursor', cursor);
  try {
    const response = await fetchFn(
      `${API_BASE}/items/${encodeURIComponent(itemId)}/events?${query}`,
      { credentials: 'same-origin', headers: { accept: 'application/json' } },
    );
    if (!response.ok) return undefined;
    const body = (await response.json()) as Partial<TimelinePage>;
    return Array.isArray(body.events)
      ? { events: body.events, next_cursor: body.next_cursor ?? null }
      : undefined;
  } catch {
    return undefined;
  }
}
