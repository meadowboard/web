import { API_BASE } from '../connection/server.ts';
import type { LabelColor, StatusCategory } from '../workspace/index.ts';

/**
 * Reading a public project without signing in (`specs/permissions.md`, Anonymous readers).
 *
 * Every request goes out without credentials, even when this browser is signed in, so a public
 * page always shows exactly what anyone on the internet sees, and a shared link never depends on
 * who opened it.
 */

export interface PublicProject {
  id: string;
  key: string;
  name: string;
  description_md: string;
  features: string[];
  updated_at: string;
}

export interface PublicStatus {
  id: string;
  name: string | null;
  name_key: string | null;
  category: StatusCategory;
  position: number;
}

export interface PublicLabel {
  id: string;
  name: string;
  color: LabelColor;
}

export interface PublicRelease {
  id: string;
  name: string;
  description_md: string;
  starts_on: string | null;
  target_on: string | null;
  released_at: string | null;
}

export interface PublicItem {
  id: string;
  project_id: string;
  number: number;
  title: string;
  body_md: string;
  status_id: string;
  priority: number;
  release_id: string | null;
  parent_item_id: string | null;
  label_ids: string[];
  start_on: string | null;
  due_on: string | null;
  rank: string;
  created_at: string;
  updated_at: string;
}

export interface PublicComment {
  id: string;
  author_actor_id: string;
  body_md: string;
  created_at: string;
  edited_at: string | null;
}

/** Everything the public pages of one project show, as loaded at `fetchedAt`. */
export interface PublicSnapshot {
  project: PublicProject;
  statuses: PublicStatus[];
  labels: PublicLabel[];
  releases: PublicRelease[];
  items: PublicItem[];
  fetchedAt: string;
}

/**
 * Why a public page could not be loaded:
 * - `not-found`: there is no public project with that key here (or it is not public).
 * - `rate-limited`: too many requests from this network; `retryAfter` is in seconds.
 * - `unreachable`: no answer, such as when offline.
 */
export type PublicFailure =
  | { kind: 'not-found' }
  | { kind: 'rate-limited'; retryAfter?: number }
  | { kind: 'unreachable' };

export class PublicReadError extends Error {
  constructor(readonly failure: PublicFailure) {
    super(failure.kind);
  }
}

/** At most this many items are loaded; a public page is for reading, not for exporting. */
export const ITEM_LIMIT = 2000;
const PAGE_SIZE = 200;

async function get<T>(path: string, fetchFn: typeof fetch): Promise<T> {
  let response: Response;
  try {
    response = await fetchFn(`${API_BASE}${path}`, {
      credentials: 'omit',
      headers: { accept: 'application/json' },
    });
  } catch {
    throw new PublicReadError({ kind: 'unreachable' });
  }
  // With anonymous reads turned off, the server answers 401: to a visitor that is the same as
  // a project that is not public.
  if (response.status === 404 || response.status === 401 || response.status === 403)
    throw new PublicReadError({ kind: 'not-found' });
  if (response.status === 429) {
    const retry = Number(response.headers.get('retry-after'));
    throw new PublicReadError({
      kind: 'rate-limited',
      ...(Number.isFinite(retry) && retry > 0 ? { retryAfter: retry } : {}),
    });
  }
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !/^application\/json\b/.test(type))
    throw new PublicReadError({ kind: 'unreachable' });
  try {
    return (await response.json()) as T;
  } catch {
    throw new PublicReadError({ kind: 'unreachable' });
  }
}

/** Follows `next_cursor` until the last page or `limit` entries. */
async function pages<T>(
  path: string,
  field: string,
  fetchFn: typeof fetch,
  limit = Number.POSITIVE_INFINITY,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  do {
    const separator = path.includes('?') ? '&' : '?';
    const query = `${separator}limit=${PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const page: Record<string, unknown> = await get(`${path}${query}`, fetchFn);
    all.push(...((page[field] as T[] | undefined) ?? []));
    cursor = typeof page.next_cursor === 'string' ? page.next_cursor : null;
  } while (cursor && all.length < limit);
  return all.slice(0, limit);
}

/** Project keys are upper case; a link typed in lower case still finds its project. */
export const normaliseKey = (key: string) => key.trim().toUpperCase();

/** Loads a public project by its key, with its workflow and its items. */
export async function loadPublicProject(
  key: string,
  fetchFn: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<PublicSnapshot> {
  const wanted = normaliseKey(key);
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(wanted)) throw new PublicReadError({ kind: 'not-found' });
  // The anonymous viewer lists only public projects, so the key is matched among those.
  const projects = await pages<PublicProject>('/projects', 'projects', fetchFn);
  const found = projects.find((project) => project.key === wanted);
  if (!found) throw new PublicReadError({ kind: 'not-found' });
  const id = encodeURIComponent(found.id);
  const [detail, items] = await Promise.all([
    get<{
      project: PublicProject;
      statuses: PublicStatus[];
      labels: PublicLabel[];
      releases: PublicRelease[];
    }>(`/projects/${id}`, fetchFn),
    pages<PublicItem>(`/projects/${id}/items`, 'items', fetchFn, ITEM_LIMIT),
  ]);
  return {
    project: detail.project,
    statuses: [...detail.statuses].sort((a, b) => a.position - b.position),
    labels: detail.labels,
    releases: detail.releases,
    items,
    fetchedAt: now().toISOString(),
  };
}

/** One item of a public project by its reference, such as `MDW-12`. */
export async function loadPublicItem(
  projectKey: string,
  number: number,
  fetchFn: typeof fetch = fetch,
): Promise<PublicItem> {
  const ref = `${normaliseKey(projectKey)}-${number}`;
  if (!/^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,8}$/.test(ref))
    throw new PublicReadError({ kind: 'not-found' });
  const detail = await get<{ item: PublicItem }>(`/item-refs/${encodeURIComponent(ref)}`, fetchFn);
  return detail.item;
}

/** The comments on a public item, oldest first. */
export async function loadPublicComments(
  itemId: string,
  fetchFn: typeof fetch = fetch,
): Promise<PublicComment[]> {
  return pages<PublicComment>(`/items/${encodeURIComponent(itemId)}/comments`, 'comments', fetchFn);
}

const cacheKey = (host: string, key: string) => `meadowboard.public.${host}.${normaliseKey(key)}`;

/**
 * The last copy of a public project seen on this device, so its pages still open offline. Only
 * public data is kept, and only in this browser.
 */
export function cachedSnapshot(
  key: string,
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
  host = location.host,
): PublicSnapshot | undefined {
  try {
    const value = JSON.parse(storage?.getItem(cacheKey(host, key)) ?? 'null') as PublicSnapshot;
    return value && typeof value.fetchedAt === 'string' && value.project ? value : undefined;
  } catch {
    return undefined;
  }
}

export function rememberSnapshot(
  snapshot: PublicSnapshot,
  storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage,
  host = location.host,
): void {
  try {
    storage?.setItem(cacheKey(host, snapshot.project.key), JSON.stringify(snapshot));
  } catch {
    // Storage can be full or unavailable (private browsing); the page then needs the network.
  }
}

/** Forgets a project that is no longer public, so its last copy is not shown any more. */
export function forgetSnapshot(
  key: string,
  storage: Pick<Storage, 'removeItem'> | undefined = globalThis.localStorage,
  host = location.host,
): void {
  try {
    storage?.removeItem(cacheKey(host, key));
  } catch {
    // Nothing to forget.
  }
}
