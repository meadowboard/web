import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import type { ProjectHealth } from './project-health.ts';
import { API_BASE } from './server.ts';

/** A post on how a project is going (specs/mutations/postProjectUpdate.md). */
export interface ProjectUpdate {
  id: string;
  project_id: string;
  author_actor_id: string;
  on_behalf_of_actor_id: string | null;
  health: ProjectHealth;
  body_md: string;
  created_at: string;
}

export type UpdatesPage = { updates: ProjectUpdate[]; nextCursor: string | null };

const HEALTHS: readonly string[] = ['on_track', 'at_risk', 'off_track'];

function isUpdate(value: unknown): value is ProjectUpdate {
  const update = value as Partial<ProjectUpdate> | null;
  return (
    typeof update?.id === 'string' &&
    typeof update.author_actor_id === 'string' &&
    typeof update.body_md === 'string' &&
    typeof update.created_at === 'string' &&
    HEALTHS.includes(update.health as string)
  );
}

/**
 * One page of a project's updates, newest first. Updates are not synced, so they are read from
 * the server. `undefined` when it can't be reached or doesn't answer as expected.
 */
export async function readProjectUpdates(
  projectId: string,
  cursor?: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<UpdatesPage | undefined> {
  const query = new URLSearchParams({ limit: '20' });
  if (cursor) query.set('cursor', cursor);
  try {
    const response = await fetchFn(
      `${API_BASE}/projects/${encodeURIComponent(projectId)}/updates?${query}`,
      { credentials: 'same-origin', headers: { accept: 'application/json' } },
    );
    if (!response.ok) return undefined;
    const body = (await response.json()) as { updates?: unknown; next_cursor?: unknown };
    if (!Array.isArray(body.updates)) return undefined;
    return {
      updates: body.updates.filter(isUpdate),
      nextCursor: typeof body.next_cursor === 'string' ? body.next_cursor : null,
    };
  } catch {
    return undefined;
  }
}

/** Posts an update; the server answers at once and the page shows it once applied. */
export function postProjectUpdate(
  projectId: string,
  health: ProjectHealth,
  bodyMd: string,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult & { updateId: string }> {
  const updateId = uuidv7();
  return submitDirect(
    'postProjectUpdate',
    { update_id: updateId, project_id: projectId, health, body_md: bodyMd },
    fetchFn,
  ).then((result) => ({ ...result, updateId }));
}

export const deleteProjectUpdate = (updateId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('deleteProjectUpdate', { update_id: updateId }, fetchFn);
