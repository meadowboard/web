import { describe, expect, it } from 'vite-plus/test';
import { call } from './http.ts';

function answering(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
  return { fetchFn, requests };
}

describe('call', () => {
  it('sends JSON with the session cookie and returns the body', async () => {
    const { fetchFn, requests } = answering(200, { id: 'x' });
    const answer = await call<{ id: string }>('POST', '/things', { a: 1 }, fetchFn, {
      locale: 'cs',
    });
    expect(answer).toEqual({ kind: 'ok', value: { id: 'x' } });
    expect(requests[0]!.url).toBe('/v1/things');
    expect(requests[0]!.init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      body: '{"a":1}',
      headers: {
        accept: 'application/json',
        'accept-language': 'cs',
        'content-type': 'application/json',
      },
    });
  });

  it('answers 204 with no value', async () => {
    const { fetchFn } = answering(204);
    expect(await call('DELETE', '/things/1', undefined, fetchFn)).toEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('reads a problem with its title, detail, status and extensions', async () => {
    const { fetchFn } = answering(409, {
      type: 'https://meadowboard.com/problems/change_set.stale',
      title: 'The workspace changed',
      status: 409,
      detail: 'Preview again.',
      reason_key: 'change_set.stale',
      instance: 'urn:uuid:0193',
      config_version: 7,
    });
    expect(await call('POST', '/mutations', {}, fetchFn)).toEqual({
      kind: 'problem',
      reasonKey: 'change_set.stale',
      title: 'The workspace changed',
      detail: 'Preview again.',
      status: 409,
      extensions: { config_version: 7 },
    });
  });

  it('reads Retry-After', async () => {
    const { fetchFn } = answering(
      429,
      { reason_key: 'problem.rate_limited', title: 'Slow down', status: 429 },
      { 'retry-after': '12' },
    );
    expect(await call('POST', '/assistant/setup', {}, fetchFn)).toMatchObject({
      kind: 'problem',
      reasonKey: 'problem.rate_limited',
      retryAfter: 12,
    });
  });

  it('treats a problem without a body, or no answer at all, as unreachable', async () => {
    const empty = answering(502);
    expect(await call('GET', '/config', undefined, empty.fetchFn)).toEqual({
      kind: 'problem',
      reasonKey: 'problem.unreachable',
      status: 502,
      extensions: {},
    });
    const failing = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await call('GET', '/config', undefined, failing)).toEqual({
      kind: 'problem',
      reasonKey: 'problem.unreachable',
      extensions: {},
    });
  });
});
