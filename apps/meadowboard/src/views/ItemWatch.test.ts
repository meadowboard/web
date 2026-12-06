import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 7,
      title: 'Write copy',
      status_id: 's1',
      rank: 'a',
      version: 1,
    },
  },
];

type Call = { path: string; method: string; body?: { name: string; args: unknown } };

function fakeServer(options: { watching?: boolean; reject?: string; offline?: boolean } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (options.offline) throw new TypeError('offline');
      if (path === '/v1/items/i1')
        return json({
          item: records[2]!.record,
          links: [],
          attachments: [],
          watching: options.watching ?? false,
        });
      if (path === '/v1/mutations')
        return options.reject
          ? json({ reason_key: options.reject }, 422)
          : json({ status: 'applied', seq: 3 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

const account = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out',
};

async function open(withAccount = true) {
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records as never[],
    ...(withAccount ? { account: account as never } : {}),
  });
  await flush();
  await flush();
  return mounted;
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const watchButton = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper.get('.watch button');

describe('ItemWatch', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('watches an item and stops watching it', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const button = watchButton(wrapper);
    expect(button.text()).toBe('Watch');
    expect(button.attributes('aria-pressed')).toBe('false');
    expect(wrapper.get('.watch .help').text()).toContain('Watch to get notified');
    await button.trigger('click');
    await flush();
    await flush();
    expect(calls.at(-1)!.body).toMatchObject({ name: 'watchItem', args: { item_id: 'i1' } });
    expect(button.attributes('aria-pressed')).toBe('true');
    await vi.waitFor(() => expect(liveText()).toBe('You are watching this item.'));

    await button.trigger('click');
    await flush();
    await flush();
    expect(calls.at(-1)!.body).toMatchObject({ name: 'unwatchItem', args: { item_id: 'i1' } });
    expect(button.attributes('aria-pressed')).toBe('false');
    wrapper.unmount();
  });

  it('shows the current choice from the server', async () => {
    fakeServer({ watching: true });
    const { wrapper } = await open();
    expect(watchButton(wrapper).attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('.watch .help').text()).toContain('You get notified');
    wrapper.unmount();
  });

  it('keeps the choice and explains when the change fails', async () => {
    fakeServer({ reject: 'permission.denied' });
    const { wrapper } = await open();
    await watchButton(wrapper).trigger('click');
    await flush();
    await flush();
    expect(watchButton(wrapper).attributes('aria-pressed')).toBe('false');
    expect(wrapper.get('[role="alert"]').text()).toBe("That didn't work. Try again.");
    wrapper.unmount();
  });

  it('is hidden offline and without a signed-in account', async () => {
    const offline = fakeServer({ offline: true });
    let { wrapper } = await open();
    expect(offline.length).toBeGreaterThan(0);
    expect(wrapper.find('.watch').exists()).toBe(false);
    wrapper.unmount();
    vi.unstubAllGlobals();
    const calls = fakeServer();
    ({ wrapper } = await open(false));
    expect(wrapper.find('.watch').exists()).toBe(false);
    expect(calls.filter((c) => c.path.startsWith('/v1/items'))).toEqual([]);
    wrapper.unmount();
  });
});
