import { describe, expect, it } from 'vite-plus/test';
import type { Mutation } from '../protocol.ts';
import { itemSnapshot } from '../test-helpers.ts';
import { HttpError, HttpTransport } from './http.ts';
import { CursorTooOldError } from './transport.ts';

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(respond: (url: string) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url);
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const json = (body: unknown, status = 200, type = 'application/json') =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } });
const problem = (status: number, reason_key?: string) =>
  json(
    { title: 'Nope', status, ...(reason_key ? { reason_key } : {}) },
    status,
    'application/problem+json',
  );

const mutation: Mutation = {
  client_mutation_id: 'm1',
  name: 'setStatus',
  version: 1,
  args: { item_id: 'i1', status_id: 's2' },
  issued_at: '2026-12-02T20:00:00Z',
};

describe('HttpTransport', () => {
  it('gets a snapshot for the scopes', async () => {
    const snapshot = itemSnapshot([], 7);
    const { fetch, calls } = fakeFetch(() => json(snapshot));
    const transport = new HttpTransport({ baseUrl: '/v1/', fetch });
    expect(await transport.snapshot(['p1', 'p2'])).toEqual(snapshot);
    expect(calls[0]!.url).toBe('/v1/sync/snapshot?scope=p1%2Cp2');
    expect(calls[0]!.init.credentials).toBe('same-origin');
  });

  it('gets events after a cursor and maps 410 to CursorTooOldError', async () => {
    const { fetch, calls } = fakeFetch((url) =>
      url.includes('after=5') ? problem(410) : json({ events: [], next_after: 9 }),
    );
    const transport = new HttpTransport({ baseUrl: '/v1', fetch });
    expect(await transport.events(9, 100)).toEqual({ events: [], next_after: 9 });
    expect(calls[0]!.url).toBe('/v1/sync/events?after=9&limit=100');
    await expect(transport.events(5, 100)).rejects.toBeInstanceOf(CursorTooOldError);
  });

  it('posts a mutation as JSON with extra headers and returns the result', async () => {
    const { fetch, calls } = fakeFetch(() => json({ status: 'applied', seq: 12 }));
    const transport = new HttpTransport({
      baseUrl: 'https://example.test/v1',
      fetch,
      headers: async () => ({ Authorization: 'Bearer test-token' }),
    });
    expect(await transport.submit(mutation)).toEqual({ status: 'applied', seq: 12 });
    expect(calls[0]!.url).toBe('https://example.test/v1/mutations');
    expect(calls[0]!.init.method).toBe('POST');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual(mutation);
    expect(calls[0]!.init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-token',
    });
  });

  it.each([
    [400, 'mutation.args_invalid', 'mutation.args_invalid'],
    [403, 'permission.denied', 'permission.denied'],
    [404, undefined, 'mutation.rejected'],
  ])('turns a %i problem into a rejected result', async (status, reasonKey, expected) => {
    const { fetch } = fakeFetch(() => problem(status, reasonKey));
    const transport = new HttpTransport({ baseUrl: '/v1', fetch });
    expect(await transport.submit(mutation)).toEqual({ status: 'rejected', reason_key: expected });
  });

  it.each([401, 429, 500, 503])('rejects on %i so the client retries', async (status) => {
    const { fetch } = fakeFetch(() => problem(status));
    const transport = new HttpTransport({ baseUrl: '/v1', fetch });
    const error = await transport.submit(mutation).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(status);
  });

  it('turns 501 into a rejected result, since an upgrade may take long', async () => {
    const { fetch } = fakeFetch(() => problem(501, 'mutation.not_implemented'));
    const transport = new HttpTransport({ baseUrl: '/v1', fetch });
    expect(await transport.submit(mutation)).toEqual({
      status: 'rejected',
      reason_key: 'mutation.not_implemented',
    });
  });

  it.each([
    ['7', 7000],
    ['Thu, 03 Dec 2026 00:00:30 GMT', 30_000],
    ['soon', undefined],
  ])('reads Retry-After %j on 429', async (header, expected) => {
    const { fetch } = fakeFetch(
      () =>
        new Response('{}', {
          status: 429,
          headers: { 'Content-Type': 'application/problem+json', 'Retry-After': header },
        }),
    );
    const transport = new HttpTransport({
      baseUrl: '/v1',
      fetch,
      now: () => Date.parse('2026-12-03T00:00:00Z'),
    });
    const error = await transport.submit(mutation).catch((e: unknown) => e);
    expect((error as HttpError).retryAfterMs).toBe(expected);
  });

  it('rejects on a network failure', async () => {
    const { fetch } = fakeFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const transport = new HttpTransport({ baseUrl: '/v1', fetch });
    await expect(transport.events(1, 10)).rejects.toThrow('Failed to fetch');
  });
});
