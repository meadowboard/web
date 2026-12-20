import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { API_BASE } from './server.ts';

/** A web page a project points to (specs/mutations/addProjectLink.md). */
export interface ProjectLink {
  id: string;
  project_id: string;
  url: string;
  title: string;
  created_by_actor_id: string;
  created_at: string;
}

/** A project has at most this many links. */
export const MAX_PROJECT_LINKS = 50;
export const MAX_LINK_TITLE = 200;

function isLink(value: unknown): value is ProjectLink {
  const link = value as Partial<ProjectLink> | null;
  return (
    typeof link?.id === 'string' &&
    typeof link.url === 'string' &&
    typeof link.title === 'string' &&
    safeUrl(link.url) !== undefined
  );
}

/**
 * The URL when it is one the server accepts for a link: absolute `https` with a host and no
 * user info. Links are also checked when read, so nothing else is ever put in an `href`.
 */
export function safeUrl(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return;
    return url.href;
  } catch {
    return undefined;
  }
}

/**
 * A project's links, oldest first. Links are not synced, so they are read from the server.
 * `undefined` when it can't be reached or doesn't answer as expected.
 */
export async function readProjectLinks(
  projectId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ProjectLink[] | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/projects/${encodeURIComponent(projectId)}/links`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { links?: unknown };
    if (!Array.isArray(body.links)) return undefined;
    return body.links.filter(isLink);
  } catch {
    return undefined;
  }
}

export const addProjectLink = (
  projectId: string,
  link: { url: string; title: string },
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> =>
  submitDirect(
    'addProjectLink',
    { link_id: uuidv7(), project_id: projectId, url: link.url, title: link.title },
    fetchFn,
  );

export const removeProjectLink = (linkId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('removeProjectLink', { link_id: linkId }, fetchFn);
