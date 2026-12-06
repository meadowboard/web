import { submitDirect } from './direct.ts';
import { API_BASE } from './server.ts';

/**
 * Whether the signed-in person watches an item (specs/notifications.md). The choice is not
 * synced, so it is read from the item's detail and changed with mutations the server answers
 * at once. `undefined` when the server can't be reached or doesn't say.
 */
export async function readWatching(
  itemId: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/items/${encodeURIComponent(itemId)}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { watching?: unknown };
    return typeof body.watching === 'boolean' ? body.watching : undefined;
  } catch {
    return undefined;
  }
}

export const submitWatch = (itemId: string, watch: boolean, fetchFn: typeof fetch = fetch) =>
  submitDirect(watch ? 'watchItem' : 'unwatchItem', { item_id: itemId }, fetchFn);
