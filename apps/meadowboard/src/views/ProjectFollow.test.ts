import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
];

type Call = { path: string; method: string; body?: { name: string; args: unknown } };

function fakeServer(options: { following?: boolean; reject?: string; offline?: boolean } = {}) {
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
      if (path === '/v1/projects/p1')
        return json({ project: records[0]!.record, following: options.following ?? false });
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

async function open(options: { withAccount?: boolean; path?: string } = {}) {
  const mounted = await mountApp({
    path: options.path ?? '/projects/WEB',
    records: records as never[],
    ...(options.withAccount === false ? {} : { account: account as never }),
  });
  await flush();
  await flush();
  return mounted;
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const followButton = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper.get('.follow button');

describe('ProjectFollow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows a project and stops following it', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const button = followButton(wrapper);
    expect(button.text()).toBe('Follow');
    expect(button.attributes('aria-pressed')).toBe('false');
    const help = document.getElementById(button.attributes('aria-describedby')!);
    expect(help?.textContent).toContain('Follow to get notified');
    await button.trigger('click');
    await flush();
    await flush();
    expect(calls.at(-1)!.body).toMatchObject({
      name: 'followProject',
      args: { project_id: 'p1' },
    });
    expect(button.attributes('aria-pressed')).toBe('true');
    await vi.waitFor(() => expect(liveText()).toBe('You are following this project.'));

    await button.trigger('click');
    await flush();
    await flush();
    expect(calls.at(-1)!.body).toMatchObject({
      name: 'unfollowProject',
      args: { project_id: 'p1' },
    });
    expect(button.attributes('aria-pressed')).toBe('false');
    wrapper.unmount();
  });

  it('shows the current choice from the server', async () => {
    fakeServer({ following: true });
    const { wrapper } = await open();
    const button = followButton(wrapper);
    expect(button.attributes('aria-pressed')).toBe('true');
    const help = document.getElementById(button.attributes('aria-describedby')!);
    expect(help?.textContent).toContain('You get notified');
    wrapper.unmount();
  });

  it('keeps the choice and explains when the change fails', async () => {
    fakeServer({ reject: 'permission.denied' });
    const { wrapper } = await open();
    await followButton(wrapper).trigger('click');
    await flush();
    await flush();
    expect(followButton(wrapper).attributes('aria-pressed')).toBe('false');
    expect(wrapper.get('.follow [role="alert"]').text()).toBe("That didn't work. Try again.");
    wrapper.unmount();
  });

  it('is hidden offline, without a signed-in account and on project sub-pages', async () => {
    const offline = fakeServer({ offline: true });
    let { wrapper } = await open();
    expect(offline.length).toBeGreaterThan(0);
    expect(wrapper.find('.follow').exists()).toBe(false);
    wrapper.unmount();
    vi.unstubAllGlobals();

    let calls = fakeServer();
    ({ wrapper } = await open({ withAccount: false }));
    expect(wrapper.find('.follow').exists()).toBe(false);
    expect(calls.filter((c) => c.path === '/v1/projects/p1')).toEqual([]);
    wrapper.unmount();
    vi.unstubAllGlobals();

    calls = fakeServer();
    ({ wrapper } = await open({ path: '/projects/WEB/settings' }));
    expect(wrapper.find('.follow').exists()).toBe(false);
    expect(calls.filter((c) => c.path === '/v1/projects/p1')).toEqual([]);
    wrapper.unmount();
  });
});
