import { describe, expect, it, vi } from 'vite-plus/test';
import {
  appLocale,
  appMutationPolicy,
  loadMutationPolicies,
  resetMutationPoliciesForTests,
  bridgeRead,
  currentThemeName,
  submitForApp,
} from './bridge.ts';

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

describe('the app bridge host', () => {
  it('picks the app locale closest to the page, else English', () => {
    expect(appLocale('de', ['en', 'de'])).toBe('de');
    expect(appLocale('de-AT', ['en', 'de'])).toBe('de');
    expect(appLocale('cs', ['en', 'de'])).toBe('en');
    expect(appLocale('cs', undefined)).toBe('en');
  });

  it('names the theme the page shows', () => {
    const none = () => false;
    expect(currentThemeName({ dataset: { theme: 'high-contrast-dark' } }, none)).toBe(
      'high-contrast-dark',
    );
    expect(currentThemeName({ dataset: {} }, none)).toBe('light');
    expect(currentThemeName({ dataset: {} }, () => true)).toBe('high-contrast-dark');
  });

  it('reads through the public API and passes problems on by reason key', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return url.includes('missing')
        ? new Response(JSON.stringify({ reason_key: 'item.not_found' }), { status: 404 })
        : ok({ url });
    });
    await expect(bridgeRead('item.get', { item_id: 'i1' }, fetchFn)).resolves.toEqual({
      url: '/v1/items/i1',
    });
    await expect(
      bridgeRead('comments.list', { item_id: 'i1', limit: 5 }, fetchFn),
    ).resolves.toEqual({
      url: '/v1/items/i1/comments?limit=5',
    });
    await expect(
      bridgeRead('items.list', { project_id: 'p1', q: 'a b' }, fetchFn),
    ).resolves.toEqual({
      url: '/v1/items?project_id=p1&q=a+b',
    });
    await expect(bridgeRead('item.get', { item_id: 'missing' }, fetchFn)).rejects.toMatchObject({
      reason_key: 'item.not_found',
    });
  });

  it("judges an app's changes by the server's catalogue once loaded", async () => {
    resetMutationPoliciesForTests();
    const fetchFn = vi.fn(async () =>
      ok({
        mutations: [
          {
            name: 'addComment',
            versions: [1],
            scopes: ['comments:write'],
            actors: ['human', 'agent', 'app'],
            risk: 'low',
            proposable: true,
            config: null,
          },
          {
            name: 'watchItem',
            versions: [1],
            scopes: ['items:read'],
            actors: ['human'],
            risk: 'low',
            proposable: false,
            config: null,
          },
        ],
      }),
    );
    await loadMutationPolicies(fetchFn);
    await loadMutationPolicies(fetchFn);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(appMutationPolicy('addComment')).toEqual({
      scopes: ['comments:write'],
      actors: ['human', 'agent', 'app'],
      risk: 'low',
    });
    expect(appMutationPolicy('watchItem')?.actors).toEqual(['human']);
    expect(appMutationPolicy('noSuchMutation')).toBeUndefined();
    resetMutationPoliciesForTests();
  });

  it('treats an answer that is not a catalogue as no catalogue', async () => {
    resetMutationPoliciesForTests();
    await loadMutationPolicies(vi.fn(async () => ok({})));
    expect(appMutationPolicy('addComment')).toEqual({ scopes: [], actors: ['app'], risk: 'high' });
    resetMutationPoliciesForTests();
  });

  it('without a catalogue, submits for the app, which the person confirms every time', async () => {
    resetMutationPoliciesForTests();
    await loadMutationPolicies(vi.fn(async () => new Response('{}', { status: 404 })));
    expect(appMutationPolicy('addComment')).toEqual({ scopes: [], actors: ['app'], risk: 'high' });
    expect(appMutationPolicy('../x')).toBeUndefined();
    const fetchFn = vi.fn(async () => ok({ status: 'applied', seq: 3 }));
    const mutation = {
      client_mutation_id: 'c1',
      name: 'addComment',
      version: 1,
      args: {},
      via_app: 'other',
    };
    await expect(submitForApp('app-1', mutation, fetchFn)).resolves.toEqual({
      status: 'applied',
      seq: 3,
    });
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, { body: string }];
    expect(JSON.parse(init.body)).toMatchObject({ name: 'addComment', via_app: 'app-1' });
  });
});
