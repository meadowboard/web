import { API_BASE } from './server.ts';

/** How a project is going, as its newest update says (specs/mutations/postProjectUpdate.md). */
export type ProjectHealth = 'on_track' | 'at_risk' | 'off_track';

const HEALTHS: readonly string[] = ['on_track', 'at_risk', 'off_track'];
/** Pages read at most, so a huge workspace can't keep the list busy. */
const MAX_PAGES = 10;

/**
 * Each project's health from its newest update. Updates are not synced, so the list of projects
 * is read from the server, which includes every project's newest update. Projects without an
 * update are absent. `undefined` when the server can't be reached or doesn't say.
 */
export async function readProjectHealth(
  fetchFn: typeof fetch = fetch,
): Promise<Map<string, ProjectHealth> | undefined> {
  const health = new Map<string, ProjectHealth>();
  let cursor: string | null = null;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({ limit: '200' });
      if (cursor) query.set('cursor', cursor);
      const response = await fetchFn(`${API_BASE}/projects?${query}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      if (!response.ok) return undefined;
      const body = (await response.json()) as {
        latest_updates?: unknown;
        next_cursor?: unknown;
      };
      if (!Array.isArray(body.latest_updates)) return undefined;
      for (const update of body.latest_updates as { project_id?: unknown; health?: unknown }[]) {
        if (typeof update.project_id === 'string' && HEALTHS.includes(update.health as string))
          health.set(update.project_id, update.health as ProjectHealth);
      }
      cursor = typeof body.next_cursor === 'string' ? body.next_cursor : null;
      if (!cursor) break;
    }
    return health;
  } catch {
    return undefined;
  }
}
