import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
const account = {
  account: { host: 'acme.test', actorId: ME },
  signOut: async () => 'signed-out' as const,
};

const REQUEST = {
  id: 'r1',
  client: {
    client_id: 'https://desk.example.org/client.json',
    name: 'Desk assistant',
    client_host: 'desk.example.org',
    logo_uri: null,
    kind: 'metadata_document',
  },
  redirect_host: 'localhost',
  scopes: ['items:read', 'items:write'],
  resource: 'https://acme.test/mcp',
  expires_at: '2026-12-05T10:10:00Z',
};

const AGENTS = {
  agents: [
    { actor: { id: 'g1', display_name: 'Triage bot' }, details: { owner_actor_id: ME } },
    { actor: { id: 'g2', display_name: 'Someone else’s bot' }, details: { owner_actor_id: 'b2' } },
  ],
  next_cursor: null,
};

type Call = { path: string; method: string; body?: unknown };

/** Fakes the server's consent endpoints; `answer` overrides the decision's response. */
function fakeServer(request: object = REQUEST, answer?: Response) {
  const calls: Call[] = [];
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      calls.push({
        path,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(init.body as string) : undefined,
      });
      if (path === '/v1/oauth/requests/r1') return json(200, request);
      if (path.startsWith('/v1/oauth/requests/')) {
        if (!path.startsWith('/v1/oauth/requests/r1/'))
          return json(404, { reason_key: 'oauth.request_not_found' });
        return answer ?? json(200, { redirect_to: 'http://127.0.0.1:5000/cb?code=mbc_x&state=s' });
      }
      if (path.startsWith('/v1/agents')) return json(200, AGENTS);
      return json(404, { reason_key: 'problem.not_found' });
    }),
  );
  return calls;
}

async function open(path = '/authorize?request=r1') {
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);
  const mounted = await mountApp({ path, account });
  await flush();
  await flush();
  return { ...mounted, assign };
}

const button = (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], name: string) =>
  wrapper.findAll('main button').find((b) => b.text() === name)!;

describe('AuthorizeView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows who asks for what, and approves with a new agent', async () => {
    const calls = fakeServer();
    const { wrapper, assign } = await open();
    expect(wrapper.get('main h1').text()).toBe('Let Desk assistant use Meadowboard for you?');
    expect(document.title).toBe('Connect an app · Meadowboard');
    expect(wrapper.text()).toContain('Published at desk.example.org');
    expect(wrapper.findAll('main legend').map((l) => l.text())).toEqual([
      'What it may do',
      'Act as',
    ]);
    // Every requested scope starts ticked; only the person's own agents are offered.
    const checked = wrapper.findAll<HTMLInputElement>('main input[type="checkbox"]:checked');
    expect(checked.map((c) => c.element.value)).toEqual(['items:read', 'items:write']);
    expect(wrapper.text()).toContain('Triage bot');
    expect(wrapper.text()).not.toContain('Someone else');
    expect(wrapper.get<HTMLInputElement>('main input[type="text"]').element.value).toBe(
      'Desk assistant',
    );

    await wrapper.get('main input[value="items:write"]').setValue(false);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(calls.at(-1)).toEqual({
      path: '/v1/oauth/requests/r1/approve',
      method: 'POST',
      body: { scopes: ['items:read'], new_agent: { display_name: 'Desk assistant' } },
    });
    expect(assign).toHaveBeenCalledWith('http://127.0.0.1:5000/cb?code=mbc_x&state=s');
    wrapper.unmount();
  });

  it('approves for an existing agent', async () => {
    const calls = fakeServer();
    const { wrapper, assign } = await open();
    await wrapper.get('main input[type="radio"][value="g1"]').setValue(true);
    expect(wrapper.find('main input[type="text"]').exists()).toBe(false);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(calls.at(-1)?.body).toEqual({ scopes: ['items:read', 'items:write'], agent_id: 'g1' });
    expect(assign).toHaveBeenCalledOnce();
    // Once decided, the page only says it is leaving.
    expect(wrapper.text()).toContain('Taking you back');
    wrapper.unmount();
  });

  it('denies', async () => {
    const calls = fakeServer();
    const { wrapper, assign } = await open();
    await button(wrapper, 'Deny').trigger('click');
    await flush();
    expect(calls.at(-1)).toEqual({
      path: '/v1/oauth/requests/r1/deny',
      method: 'POST',
      body: undefined,
    });
    expect(assign).toHaveBeenCalledOnce();
    wrapper.unmount();
  });

  it('asks for at least one scope and an agent name before approving', async () => {
    const calls = fakeServer();
    const { wrapper, assign } = await open();
    for (const box of wrapper.findAll('main input[type="checkbox"]')) await box.setValue(false);
    await wrapper.get('main input[type="text"]').setValue('  ');
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.text()).toContain('Choose at least one thing it may do.');
    expect(wrapper.text()).toContain('Give the new agent a name.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('lets an installed app act itself, without an agent', async () => {
    const calls = fakeServer({
      ...REQUEST,
      client: {
        ...REQUEST.client,
        kind: 'app',
        name: 'com.example.files',
        client_host: 'files.example.com',
        app_id: 'p1',
      },
    });
    const { wrapper } = await open();
    expect(wrapper.text()).toContain('Installed app from files.example.com');
    expect(wrapper.findAll('main legend').map((l) => l.text())).toEqual(['What it may do']);
    expect(calls.some((c) => c.path.startsWith('/v1/agents'))).toBe(false);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(calls.at(-1)?.body).toEqual({ scopes: ['items:read', 'items:write'] });
    wrapper.unmount();
  });

  it('says when a request is no longer valid', async () => {
    fakeServer();
    const { wrapper } = await open('/authorize?request=gone');
    expect(wrapper.get('main h1').text()).toBe('This request is no longer valid');
    wrapper.unmount();
  });

  it('shows why the server refused', async () => {
    fakeServer(
      REQUEST,
      new Response(JSON.stringify({ reason_key: 'permission.denied' }), {
        status: 403,
        headers: { 'content-type': 'application/problem+json' },
      }),
    );
    const { wrapper, assign } = await open();
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toContain("You can't create agents");
    expect(assign).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
