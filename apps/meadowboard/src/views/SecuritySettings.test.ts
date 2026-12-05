import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const SESSIONS = {
  sessions: [
    {
      id: 's-old',
      created_at: '2026-11-01T08:00:00Z',
      last_seen_at: '2026-11-20T08:00:00Z',
      expires_at: '2027-01-01T08:00:00Z',
      credential_kind: 'passkey',
      user_agent: 'Phone browser',
      current: false,
    },
    {
      id: 's-here',
      created_at: '2026-12-01T08:00:00Z',
      last_seen_at: '2026-12-04T08:00:00Z',
      expires_at: '2027-01-01T08:00:00Z',
      credential_kind: 'email_code',
      user_agent: null,
      current: true,
    },
  ],
};
const CONNECTIONS = {
  connections: [
    {
      id: 'c1',
      client: {
        client_id: 'https://desk.example.org/client.json',
        name: 'Desk assistant',
        client_host: 'desk.example.org',
        logo_uri: null,
        kind: 'metadata_document',
      },
      actor_id: 'g1',
      scopes: ['items:read', 'comments:write'],
      created_at: '2026-12-01T09:00:00Z',
      last_used_at: null,
    },
  ],
};

type Call = { path: string; method: string };

function fakeServer() {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method });
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (path === '/v1/me/sessions') return json(SESSIONS);
      if (path === '/v1/me/connections') return json(CONNECTIONS);
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open(signOut = vi.fn(async () => 'signed-out' as const)) {
  const mounted = await mountApp({
    path: '/preferences',
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut },
    records: [{ kind: 'actor', record: { id: 'g1', kind: 'agent', display_name: 'Triage bot' } }],
  });
  await flush();
  await flush();
  const section = mounted.wrapper
    .findAll('main section')
    .find((s) => s.find('h2').text() === 'Sign-ins and connections')!;
  return { ...mounted, section, signOut };
}

describe('SecuritySettings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lists sessions, this device first, and ends another one', async () => {
    const calls = fakeServer();
    const { wrapper, section } = await open();
    const rows = section.findAll('ul')[0]!.findAll('li');
    expect(rows.map((row) => row.find('.row-title').text())).toEqual([
      'Signed in with an emailed code This device',
      'Signed in with a passkey',
    ]);
    // Only other sessions can be ended from the list.
    expect(rows[0]!.find('button').exists()).toBe(false);
    const end = rows[1]!.get('button');
    expect(end.attributes('aria-label')).toMatch(
      /^Sign out of the session last active .*\(Signed in with a passkey\)$/,
    );
    await end.trigger('click');
    await flush();
    expect(calls.at(-1)).toEqual({ path: '/v1/me/sessions/s-old', method: 'DELETE' });
    expect(section.findAll('ul')[0]!.findAll('li')).toHaveLength(1);
    wrapper.unmount();
  });

  it('lists connections with what they may do, and disconnects one', async () => {
    const calls = fakeServer();
    const { wrapper, section } = await open();
    const row = section.findAll('ul')[1]!.get('li');
    expect(row.text()).toContain('Desk assistant');
    expect(row.text()).toContain('From desk.example.org');
    expect(row.text()).toContain('Acts as Triage bot');
    expect(row.text()).toContain('May: See items and Write comments');
    expect(row.text()).toContain('not used yet');
    await row.get('button[aria-label="Disconnect Desk assistant"]').trigger('click');
    await flush();
    expect(calls.at(-1)).toEqual({ path: '/v1/me/connections/c1', method: 'DELETE' });
    expect(section.text()).toContain('Nothing is connected.');
    wrapper.unmount();
  });

  it('signs out everywhere after confirming', async () => {
    fakeServer();
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);
    const { wrapper, section, signOut } = await open();
    const open_ = section.findAll('button').find((b) => b.text() === 'Sign out everywhere')!;
    await open_.trigger('click');
    await flush();
    const dialog = wrapper.get('dialog');
    expect(dialog.text()).toContain("You'll be signed out here and on 1 other session.");
    expect(dialog.text()).toContain('1 connection will be disconnected.');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Sign out everywhere')!
      .trigger('click');
    await flush();
    expect(signOut).toHaveBeenCalledWith(true);
    expect(assign).toHaveBeenCalledWith('/sign-in');
    wrapper.unmount();
  });

  it('says when sign-ins and connections cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const { wrapper, section } = await open();
    expect(section.text()).toContain("couldn't be loaded");
    wrapper.unmount();
  });
});
