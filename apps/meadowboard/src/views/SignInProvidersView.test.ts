import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const STAFF = {
  id: '01938a00-0000-7000-8000-00000000e001',
  source: 'workspace',
  name: 'Staff login',
  issuer: 'https://login.example.com/realms/staff',
  client_id: 'meadowboard',
  has_client_secret: true,
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
};
const SERVER = {
  ...STAFF,
  id: '01938a00-0000-7000-8000-00000000e002',
  source: 'deployment',
  name: 'Company SSO',
  issuer: 'https://sso.example.com',
  has_client_secret: false,
};

type Call = { path: string; method: string; body?: Record<string, unknown> };

/** A fake server. `forbidden` answers 403; `reject` fails every save with that reason. */
function fakeServer(options: { forbidden?: boolean; reject?: string } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, method, body });
      if (options.forbidden) return json({ reason_key: 'permission.denied' }, 403);
      if (method === 'GET' && path === '/v1/oidc-providers')
        return json({
          providers: [SERVER, STAFF],
          redirect_uri: 'https://acme.test/v1/auth/oidc/callback',
        });
      if (method === 'POST' || method === 'PUT') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        return json(
          {
            ...STAFF,
            id: method === 'POST' ? '01938a00-0000-7000-8000-00000000e003' : path.split('/').at(-1),
            name: body.name,
            issuer: body.issuer,
            client_id: body.client_id,
            has_client_secret:
              typeof body.client_secret === 'string' ||
              (body.client_secret === undefined && method === 'PUT'),
            updated_at: '2026-12-05T08:00:00Z',
          },
          method === 'POST' ? 201 : 200,
        );
      }
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open() {
  const mounted = await mountApp({
    path: '/sign-in-providers',
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

type Wrapper = Awaited<ReturnType<typeof open>>['wrapper'];
const dialog = (wrapper: Wrapper) => wrapper.get('dialog[open]');
const dialogButton = (wrapper: Wrapper, text: string) =>
  dialog(wrapper)
    .findAll('button')
    .find((b) => b.text() === text)!;
const field = (wrapper: Wrapper, label: string) => {
  const l = dialog(wrapper)
    .findAll('label')
    .find((x) => x.text().startsWith(label))!;
  return dialog(wrapper).get(`#${l.attributes('for')}`);
};
const button = (wrapper: Wrapper, label: string) =>
  wrapper.findAll('main button').find((b) => (b.attributes('aria-label') ?? b.text()) === label)!;

describe('SignInProvidersView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists the workspace's providers, the server's, and the redirect address", async () => {
    fakeServer();
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Single sign-on');
    expect(document.title).toBe('Single sign-on · Meadowboard');
    expect(wrapper.get('code').text()).toBe('https://acme.test/v1/auth/oidc/callback');
    expect(wrapper.findAll('main h3').map((h) => h.text())).toEqual(['Staff login']);
    expect(wrapper.text()).toContain('https://login.example.com/realms/staff');
    expect(wrapper.findAll('.plain li').map((li) => li.text())).toEqual([
      'Company SSOhttps://sso.example.com',
    ]);
    // Only the workspace's own provider can be changed.
    expect(button(wrapper, 'Change provider Company SSO')).toBeUndefined();
    expect(button(wrapper, 'Change provider Staff login').exists()).toBe(true);
    wrapper.unmount();
  });

  it('adds a provider with a secret, and a public one without', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await button(wrapper, 'Add a provider').trigger('click');
    await flush();
    await dialogButton(wrapper, 'Check and save').trigger('click');
    await flush();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(dialog(wrapper).text()).toContain('Enter a name.');
    expect(dialog(wrapper).text()).toContain("Enter the issuer's address");

    await field(wrapper, 'Name').setValue(' Contractors ');
    await field(wrapper, 'Issuer').setValue('https://idp.example.org');
    await field(wrapper, 'Client ID').setValue('mb');
    await field(wrapper, 'Client secret').setValue('s3cret');
    await dialog(wrapper).get('form').trigger('submit');
    await flush();
    expect(calls.at(-1)).toEqual({
      path: '/v1/oidc-providers',
      method: 'POST',
      body: {
        name: 'Contractors',
        issuer: 'https://idp.example.org',
        client_id: 'mb',
        client_secret: 's3cret',
      },
    });
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    expect(wrapper.findAll('main h3').map((h) => h.text())).toEqual(['Contractors', 'Staff login']);
    expect(document.activeElement?.textContent?.trim()).toBe('Contractors');

    await button(wrapper, 'Add a provider').trigger('click');
    await flush();
    await field(wrapper, 'Name').setValue('Public');
    await field(wrapper, 'Issuer').setValue('https://public.example.org');
    await field(wrapper, 'Client ID').setValue('spa');
    await dialog(wrapper).get('input[type="checkbox"]').setValue(true);
    await dialog(wrapper).get('form').trigger('submit');
    await flush();
    expect(calls.at(-1)?.body).toEqual({
      name: 'Public',
      issuer: 'https://public.example.org',
      client_id: 'spa',
      client_secret: null,
    });
    wrapper.unmount();
  });

  it('keeps the stored secret only while the issuer stays the same', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await button(wrapper, 'Change provider Staff login').trigger('click');
    await flush();
    expect(dialog(wrapper).text()).toContain('Leave empty to keep the stored secret.');
    await field(wrapper, 'Name').setValue('Staff');
    await dialog(wrapper).get('form').trigger('submit');
    await flush();
    expect(calls.at(-1)).toEqual({
      path: `/v1/oidc-providers/${STAFF.id}`,
      method: 'PUT',
      body: { name: 'Staff', issuer: STAFF.issuer, client_id: 'meadowboard' },
    });

    await button(wrapper, 'Change provider Staff').trigger('click');
    await flush();
    await field(wrapper, 'Issuer').setValue('https://new.example.com');
    expect(dialog(wrapper).text()).toContain("The stored secret isn't sent to a new issuer.");
    wrapper.unmount();
  });

  it('explains what the server rejected', async () => {
    fakeServer({ reject: 'oidc_provider.unreachable' });
    const { wrapper } = await open();
    await button(wrapper, 'Add a provider').trigger('click');
    await flush();
    await field(wrapper, 'Name').setValue('X');
    await field(wrapper, 'Issuer').setValue('https://nowhere.example');
    await field(wrapper, 'Client ID').setValue('x');
    await dialog(wrapper).get('form').trigger('submit');
    await flush();
    expect(dialog(wrapper).get('[role="alert"]').text()).toContain(
      "The issuer didn't answer with its OpenID Connect configuration.",
    );
    expect(wrapper.find('dialog[open]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('removes a provider after confirming', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await button(wrapper, 'Remove provider Staff login').trigger('click');
    await flush();
    expect(dialog(wrapper).text()).toContain('Remove Staff login?');
    await dialogButton(wrapper, 'Remove provider').trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      method: 'DELETE',
      path: `/v1/oidc-providers/${STAFF.id}`,
    });
    expect(wrapper.findAll('main h3')).toHaveLength(0);
    expect(wrapper.text()).toContain('None yet.');
    expect(document.activeElement?.textContent?.trim()).toBe("This workspace's providers");
    wrapper.unmount();
  });

  it('is only for owners and admins, on a server', async () => {
    fakeServer({ forbidden: true });
    const { wrapper } = await open();
    expect(wrapper.text()).toContain('Only owners and admins can see and change single sign-on.');
    wrapper.unmount();
    const offline = await mountApp({ path: '/sign-in-providers' });
    expect(offline.wrapper.text()).toContain('Sign in to a workspace to see it.');
    offline.wrapper.unmount();
  });
});
