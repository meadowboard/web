import { describe, expect, it, vi } from 'vite-plus/test';
import {
  cachedSnapshot,
  forgetSnapshot,
  loadPublicProject,
  PublicReadError,
  rememberSnapshot,
  type PublicSnapshot,
} from './api.ts';

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
const project = { id: 'p1', key: 'MDW', name: 'Meadow', description_md: '', features: [] };

function server(routes: Record<string, () => Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const path = url.split('?')[0]!;
    const route = routes[path];
    return route ? route() : json({ reason_key: 'problem.not_found' }, { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe('loadPublicProject', () => {
  it('finds the project by key and loads its workflow and every page of items, without credentials', async () => {
    let page = 0;
    const { fetchFn, calls } = server({
      '/v1/projects': () =>
        json({ projects: [{ ...project, id: 'p0', key: 'OTHER' }, project], next_cursor: null }),
      '/v1/projects/p1': () =>
        json({
          project,
          statuses: [
            { id: 's2', category: 'done', position: 1 },
            { id: 's1', category: 'todo', position: 0 },
          ],
          labels: [],
          cycles: [],
          releases: [],
        }),
      '/v1/projects/p1/items': () =>
        page++ === 0
          ? json({ items: [{ id: 'a' }], next_cursor: 'c1' })
          : json({ items: [{ id: 'b' }], next_cursor: null }),
    });
    const snapshot = await loadPublicProject(
      'mdw',
      fetchFn,
      () => new Date('2026-12-07T10:00:00Z'),
    );
    expect(snapshot.project.key).toBe('MDW');
    expect(snapshot.statuses.map((status) => status.id)).toEqual(['s1', 's2']);
    expect(snapshot.items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(snapshot.fetchedAt).toBe('2026-12-07T10:00:00.000Z');
    expect(calls.some((call) => call.url.includes('cursor=c1'))).toBe(true);
    expect(calls.every((call) => call.init?.credentials === 'omit')).toBe(true);
  });

  it.each([
    [
      'a project that is not listed',
      { '/v1/projects': () => json({ projects: [], next_cursor: null }) },
    ],
    [
      'anonymous reads turned off',
      { '/v1/projects': () => json({ reason_key: 'problem.unauthorized' }, { status: 401 }) },
    ],
  ])('reports %s as not found', async (_, routes) => {
    const { fetchFn } = server(routes);
    await expect(loadPublicProject('MDW', fetchFn)).rejects.toMatchObject({
      failure: { kind: 'not-found' },
    });
  });

  it('rejects a key that cannot be a project key without asking the server', async () => {
    const { fetchFn } = server({});
    await expect(loadPublicProject('../me', fetchFn)).rejects.toBeInstanceOf(PublicReadError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('reports the rate limit with its Retry-After', async () => {
    const { fetchFn } = server({
      '/v1/projects': () =>
        json(
          { reason_key: 'problem.rate_limited' },
          {
            status: 429,
            headers: { 'retry-after': '30', 'content-type': 'application/problem+json' },
          },
        ),
    });
    await expect(loadPublicProject('MDW', fetchFn)).rejects.toMatchObject({
      failure: { kind: 'rate-limited', retryAfter: 30 },
    });
  });

  it('reports a network failure as unreachable', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    await expect(loadPublicProject('MDW', fetchFn)).rejects.toMatchObject({
      failure: { kind: 'unreachable' },
    });
  });
});

describe('the copy kept on this device', () => {
  it('is kept per host and key, and can be forgotten', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    };
    const snapshot = { project, fetchedAt: '2026-12-07T10:00:00Z' } as unknown as PublicSnapshot;
    rememberSnapshot(snapshot, storage, 'example.test');
    expect(cachedSnapshot('mdw', storage, 'example.test')).toEqual(snapshot);
    expect(cachedSnapshot('MDW', storage, 'other.test')).toBeUndefined();
    forgetSnapshot('MDW', storage, 'example.test');
    expect(cachedSnapshot('MDW', storage, 'example.test')).toBeUndefined();
  });
});
