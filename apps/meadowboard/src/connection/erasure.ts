import { submitDirect } from './direct.ts';
import { call, type Answer } from './http.ts';
import { readAll } from './members.ts';

/**
 * Erasing text and personal data from the workspace (`specs/erasure.md`). For owners and admins
 * only, and never synced: the lists are read when the page asks, and the server decides each
 * erasure at once.
 */

/** A deleted item or comment the event log remembers (the `DeletedContent` schema). */
export interface DeletedContent {
  kind: 'item' | 'comment';
  id: string;
  project_id: string;
  item_id: string | null;
  reference: string;
  /** The item's last title; null for a comment and once the text was erased. */
  title: string | null;
  author_id: string;
  deleted_at: string;
  deleted_by: string;
  erased_at: string | null;
  erased_by: string | null;
  /** Whether a hold keeps it from being erased. */
  held: boolean;
}

/** A project whose content can't be erased for now (the `ErasureHold` schema). */
export interface ErasureHold {
  project_id: string;
  held_by: string;
  held_at: string;
}

/** An actor with its status; those who left are `disabled`. */
export interface ListedActor {
  id: string;
  kind: string;
  display_name: string;
  erased?: boolean;
  status: 'active' | 'disabled';
}

export interface DeletedFilter {
  projectId?: string;
  authorId?: string;
  erased?: boolean;
}

export interface DeletedPage {
  deleted_content: DeletedContent[];
  next_cursor: string | null;
}

/** A page of deleted items and comments, latest deletion first. */
export function listDeletedContent(
  filter: DeletedFilter,
  cursor: string | null = null,
  fetchFn: typeof fetch = fetch,
): Promise<Answer<DeletedPage>> {
  const query = new URLSearchParams({ limit: '50' });
  if (filter.projectId) query.set('project_id', filter.projectId);
  if (filter.authorId) query.set('author_id', filter.authorId);
  if (filter.erased !== undefined) query.set('erased', String(filter.erased));
  if (cursor) query.set('cursor', cursor);
  return call('GET', `/deleted-content?${query}`, undefined, fetchFn);
}

export const listErasureHolds = (
  fetchFn: typeof fetch = fetch,
): Promise<Answer<{ holds: ErasureHold[] }>> => call('GET', '/erasure-holds', undefined, fetchFn);

/** Everyone the workspace knows, also those who left. */
export const listAllActors = (fetchFn: typeof fetch = fetch) =>
  readAll<ListedActor>('/actors', 'actors', fetchFn, { include_disabled: 'true' });

export const eraseContent = (
  entry: Pick<DeletedContent, 'kind' | 'id'>,
  fetchFn: typeof fetch = fetch,
) =>
  entry.kind === 'item'
    ? submitDirect('eraseItem', { item_id: entry.id }, fetchFn)
    : submitDirect('eraseComment', { comment_id: entry.id }, fetchFn);

export const erasePerson = (actorId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('erasePerson', { actor_id: actorId }, fetchFn);

export const setErasureHold = (projectId: string, held: boolean, fetchFn: typeof fetch = fetch) =>
  submitDirect('setErasureHold', { project_id: projectId, held }, fetchFn);
