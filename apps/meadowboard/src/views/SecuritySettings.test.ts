import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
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

const PASSKEY = {
  id: 'p1',
  name: 'Laptop',
  created_at: '2026-11-01T08:00:00Z',
  last_used_at: '2026-12-04T08:00:00Z',
};

type Call = { path: string; method: string; body?: unknown };

/** `reauth` makes every passkey change answer that the sign-in is too old. */
function fakeServer(reauth = false) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: {
            'content-type': status >= 400 ? 'application/problem+json' : 'application/json',
          },
        });
      if (reauth && path.startsWith('/v1/me/passkeys') && method !== 'GET')
        return json({ reason_key: 'auth.reauthentication_required' }, 403);
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (path === '/v1/me/passkeys' && method === 'GET') return json({ passkeys: [PASSKEY] });
      if (path === '/v1/me/passkeys/options')
        return json({
          challenge_id: 'ch1',
          options: {
            rp: { name: 'Meadowboard', id: 'acme.test' },
            user: { id: 'dXNlcg', name: 'jana@example.org', displayName: 'Jana' },
            challenge: 'Y2hhbGxlbmdl',
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          },
        });
      if (path === '/v1/me/passkeys')
        return json(
          { id: 'p2', name: 'Phone', created_at: '2026-12-05T00:00:00Z', last_used_at: null },
          201,
        );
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
    const rows = section.findAll('ul')[1]!.findAll('li');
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
    expect(section.findAll('ul')[1]!.findAll('li')).toHaveLength(1);
    wrapper.unmount();
  });

  it('lists connections with what they may do, and disconnects one', async () => {
    const calls = fakeServer();
    const { wrapper, section } = await open();
    const row = section.findAll('ul')[2]!.get('li');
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

  it('lists passkeys, removes one, and adds a new one with the browser', async () => {
    const calls = fakeServer();
    const created = {
      id: 'cred',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      getClientExtensionResults: () => ({}),
      response: {
        clientDataJSON: new Uint8Array([4]).buffer,
        attestationObject: new Uint8Array([5]).buffer,
        getTransports: () => ['internal'],
      },
    };
    const create = vi.fn(async () => created);
    vi.stubGlobal('PublicKeyCredential', class {});
    Object.defineProperty(navigator, 'credentials', { value: { create }, configurable: true });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, 'credentials');
    });
    const { wrapper, section } = await open();
    const passkeys = section.findAll('ul')[0]!;
    expect(passkeys.text()).toContain('Laptop');
    expect(passkeys.text()).toContain('last used');

    await passkeys.get('button[aria-label="Remove passkey Laptop"]').trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({ path: '/v1/me/passkeys/p1', method: 'DELETE' });
    expect(section.text()).toContain('You have no passkeys yet.');

    // A name is needed first.
    await section.get('form').trigger('submit');
    await flush();
    expect(section.text()).toContain('Give the passkey a name.');
    await section.get('form input').setValue('Phone');
    await section.get('form').trigger('submit');
    await flush();
    await flush();
    expect(create).toHaveBeenCalledOnce();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/me/passkeys',
      method: 'POST',
      body: {
        challenge_id: 'ch1',
        name: 'Phone',
        credential: {
          id: 'cred',
          rawId: 'AQID',
          response: { clientDataJSON: 'BA', attestationObject: 'BQ', transports: ['internal'] },
        },
      },
    });
    expect(section.findAll('ul')[0]!.text()).toContain('Phone');
    wrapper.unmount();
  });

  it('asks to sign in again when the sign-in is too old for a passkey change', async () => {
    fakeServer(true);
    const { wrapper, section } = await open();
    await section.get('button[aria-label="Remove passkey Laptop"]').trigger('click');
    await flush();
    expect(section.text()).toContain('needs a sign-in from the last 10 minutes');
    expect(section.get('a[href^="/sign-in/again"]').attributes('href')).toBe(
      '/sign-in/again?return_to=%2Fpreferences',
    );
    expect(section.text()).toContain('Laptop');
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
