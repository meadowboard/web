import { submitDirect } from './direct.ts';
import { readAll } from './members.ts';

/**
 * The actors given explicit access to a restricted item (specs/permissions.md). Access grants
 * are not synced, so they are read from `listActors` with the `item` filter and changed with
 * mutations the server answers at once.
 */
export interface ItemAccessEntry {
  id: string;
  kind: 'human' | 'agent' | 'app';
  display_name: string;
}

export const listItemAccess = (itemId: string, fetchFn: typeof fetch = fetch) =>
  readAll<ItemAccessEntry>('/actors', 'actors', fetchFn, { item: itemId });

export const submitItemAccess = (
  name: 'grantItemAccess' | 'revokeItemAccess',
  itemId: string,
  actorId: string,
  fetchFn: typeof fetch = fetch,
) => submitDirect(name, { item_id: itemId, actor_id: actorId }, fetchFn);
