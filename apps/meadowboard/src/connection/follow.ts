import { submitDirect } from './direct.ts';
import { API_BASE } from './server.ts';

/**
 * Whether the signed-in person follows a project's updates (specs/notifications.md). The
 * choice is not synced, so it is read from the project's detail and changed with mutations the
 * server answers at once. `undefined` when the server can't be reached or doesn't say.
 */
export async function readFollowing(
  projectId: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/projects/${encodeURIComponent(projectId)}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { following?: unknown };
    return typeof body.following === 'boolean' ? body.following : undefined;
  } catch {
    return undefined;
  }
}

export const submitFollow = (projectId: string, follow: boolean, fetchFn: typeof fetch = fetch) =>
  submitDirect(follow ? 'followProject' : 'unfollowProject', { project_id: projectId }, fetchFn);
