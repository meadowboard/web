import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
const member = (id: string, name: string, role: string) => ({
  actor: { id, kind: 'human', display_name: name },
  role,
  joined_at: '2026-10-01T08:00:00Z',
});
const agent = (id: string, name: string, owner: string, extra: Record<string, unknown> = {}) => ({
  actor: { id, kind: 'agent', display_name: name },
  status: 'active',
  details: {
    owner_actor_id: owner,
    description: null,
    autonomy_level: 'propose',
    granted_scopes: ['items:read', 'items:propose'],
    model_hint: null,
  },
  client_id: 'c-' + id,
  ...extra,
});

type Call = { path: string; method: string; body?: Record<string, unknown> };

/** A fake server. `role` is the viewer's role; `reject` rejects every mutation. */
function fakeServer(
  options: {
    role?: string;
    reject?: string;
    elevated?: boolean;
    none?: boolean;
    pausedAt?: string;
  } = {},
) {
  const calls: Call[] = [];
  const agents = [
    agent('g1', 'Triage bot', ME, options.pausedAt ? { paused_at: options.pausedAt } : {}),
    agent('g2', 'Release notes', 'a2', { client_id: null }),
    ...(options.elevated
      ? [
          agent('g3', 'Watcher', ME, {
            details: {
              owner_actor_id: ME,
              description: null,
              autonomy_level: 'auto',
              granted_scopes: ['items:read', 'confidential:read'],
              model_hint: null,
            },
          }),
        ]
      : []),
  ];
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
      if (path.startsWith('/v1/agents?'))
        return json({ agents: options.none ? [] : agents, next_cursor: null });
      if (path.startsWith('/v1/members'))
        return json({
          members: [member(ME, 'Jana', options.role ?? 'member'), member('a2', 'Ada', 'admin')],
          next_cursor: null,
        });
      if (path === '/v1/agents/g1/stats')
        return json({
          agent_id: 'g1',
          since: '2026-11-05T00:00:00Z',
          until: '2026-12-05T00:00:00Z',
          proposals: { open: 2, approved: 9, rejected: 3, conflict: 0, superseded: 1 },
          approval_rate: 0.75,
          mutations_applied: 1,
          median_review_seconds: 7200,
        });
      if (path.endsWith('/client-secret'))
        return json({ client_id: 'c-new', client_secret: 'mbcs_secret' }, 201);
      if (path === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        if (body.name === 'createAgent')
          agents.push(agent(body.args.agent_id, body.args.display_name, ME, { client_id: null }));
        return json({ status: 'applied', seq: 9 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open(records: unknown[] = []) {
  const mounted = await mountApp({
    path: '/agents',
    records: records as never[],
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

const mutations = (calls: Call[]) =>
  calls.filter((c) => c.path === '/v1/mutations').map((c) => [c.body?.name, c.body?.args]);
const listRows = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper.findAll('main ul.rows > li');

describe('AgentsView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lists agents with their owner, autonomy and scopes', async () => {
    fakeServer();
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Agents');
    expect(document.title).toBe('Agents · Meadowboard');
    const rows = listRows(wrapper);
    expect(rows.map((row) => row.find('.row-title').text())).toEqual([
      'Release notes',
      'Triage bot',
    ]);
    expect(rows[1]!.text()).toContain('Owner: Jana. Propose everything');
    expect(rows[1]!.text()).toContain('May: See items and Propose changes to items for review');
    expect(rows[0]!.text()).toContain("No credentials yet, so it can't sign in.");
    // A member manages only their own agents.
    expect(rows[0]!.find('button').exists()).toBe(false);
    expect(rows[1]!.findAll('button').map((b) => b.text())).toEqual([
      'Edit',
      'New credentials',
      'Pause',
      'Disable',
    ]);
    wrapper.unmount();
  });

  it('shows the MCP server address to copy and the prompts it offers', async () => {
    fakeServer();
    const writeText = vi.fn(async () => {});
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as never);
    const { wrapper } = await open();
    const section = wrapper.get('section.mcp');
    expect(section.get('h2').text()).toBe('Connect an AI assistant');
    const address = `${location.origin}/mcp`;
    expect(section.get('[data-mcp-address]').text()).toBe(address);
    expect(section.findAll('.prompts dt').map((dt) => dt.text())).toEqual([
      'setup_workspace',
      'review_stuck_work',
      'plan_cycle',
      'review_cycle',
      'write_project_update',
      'work_next_item',
      'write_release_notes',
      'triage_new_items',
      'break_down_item',
      'review_timesheet',
      'import_items',
    ]);
    // Every prompt has its description from the catalogue.
    for (const dd of section.findAll('.prompts dd')) expect(dd.text()).not.toMatch(/^agents\./);
    await section.get('button[aria-label="Copy the MCP server address"]').trigger('click');
    await flush();
    expect(writeText).toHaveBeenCalledWith(address);
    wrapper.unmount();
  });

  it('links an agent with proposals waiting to the review queue filtered to it', async () => {
    fakeServer();
    const proposal = (id: string, status = 'open') => ({
      kind: 'proposal',
      record: {
        id,
        item_id: null,
        proposer_actor_id: 'g1',
        mutation: { name: 'createItem', version: 1, args: { title: id } },
        status,
        created_at: '2026-12-01T08:00:00Z',
      },
    });
    const { wrapper } = await open([proposal('pr1'), proposal('pr2'), proposal('pr3', 'approved')]);
    const [releaseNotes, triage] = listRows(wrapper);
    expect(releaseNotes!.find('a.waiting').exists()).toBe(false);
    const link = triage!.get('a.waiting');
    expect(link.text()).toBe('2 proposals waiting');
    expect(link.attributes('href')).toBe('/inbox?agent=g1');
    wrapper.unmount();
  });

  it('offers members only what they may grant; admins get everything', async () => {
    fakeServer();
    const { wrapper } = await open();
    const form = wrapper.get('main form');
    expect(form.findAll('input[type="radio"]').map((r) => r.element.getAttribute('value'))).toEqual(
      ['propose', 'auto_low_risk'],
    );
    expect(form.find('input[value="confidential:read"]').exists()).toBe(false);
    wrapper.unmount();

    fakeServer({ role: 'admin' });
    const admin = await open();
    const adminForm = admin.wrapper.get('main form');
    expect(adminForm.findAll('input[type="radio"]')).toHaveLength(3);
    expect(adminForm.find('input[value="confidential:read"]').exists()).toBe(true);
    expect(listRows(admin.wrapper)[0]!.find('button').exists()).toBe(true);
    admin.wrapper.unmount();
  });

  it('registers an agent and shows its new credentials once', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.text()).toContain('Enter a name for the agent.');
    expect(mutations(calls)).toEqual([]);

    await wrapper.findAll('main form input')[0]!.setValue(' Docs helper ');
    await wrapper.get('main form input[value="auto_low_risk"]').setValue(true);
    await wrapper.get('main form input[value="comments:write"]').setValue(true);
    await wrapper.get('main form input[value="items:propose"]').setValue(false);
    await wrapper.get('main form').trigger('submit');
    await flush();
    await flush();
    const [name, args] = mutations(calls).at(-1)!;
    expect(name).toBe('createAgent');
    expect(args).toMatchObject({
      display_name: 'Docs helper',
      autonomy_level: 'auto_low_risk',
      granted_scopes: ['items:read', 'comments:read', 'comments:write', 'projects:read'],
    });
    const agentId = (args as Record<string, string>).agent_id;
    expect(calls.find((c) => c.path === `/v1/agents/${agentId}/client-secret`)?.body).toEqual({
      revoke_tokens: false,
    });
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Credentials for Docs helper');
    expect(dialog.text()).toContain('mbcs_secret');
    expect(dialog.text()).toContain('/oauth/token');
    wrapper.unmount();
  });

  it('replaces credentials after confirming, optionally ending tokens', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="New credentials for Triage bot"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Replace the credentials of Triage bot?');
    await dialog.get('input[type="checkbox"]').setValue(true);
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Replace credentials')!
      .trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/agents/g1/client-secret',
      method: 'POST',
      body: { revoke_tokens: true },
    });
    expect(wrapper.get('dialog[open]').text()).toContain('mbcs_secret');
    wrapper.unmount();
  });

  it('disables an agent after confirming, and enables it again', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Disable Triage bot"]').trigger('click');
    await flush();
    await wrapper
      .get('dialog[open]')
      .findAll('button')
      .find((b) => b.text() === 'Disable agent')!
      .trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual(['disableAgent', { agent_id: 'g1' }]);
    const row = listRows(wrapper)[1]!;
    expect(row.find('.row-title').text()).toBe('Triage bot Disabled');
    await row.get('button[aria-label="Enable Triage bot"]').trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual(['enableAgent', { agent_id: 'g1' }]);
    // Enabling doesn't bring credentials back.
    expect(listRows(wrapper)[1]!.text()).toContain("No credentials yet, so it can't sign in.");
    wrapper.unmount();
  });

  it('pauses an agent at once and resumes it, keeping focus on the button', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Pause Triage bot"]').trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual(['pauseAgent', { agent_id: 'g1' }]);
    let row = listRows(wrapper)[1]!;
    expect(row.find('.row-title').text()).toBe('Triage bot Paused');
    expect(row.text()).toContain('Its changes are refused until someone resumes it.');
    const resume = row.get('button[aria-label="Resume Triage bot"]');
    expect(document.activeElement).toBe(resume.element);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Paused Triage bot. Its changes are refused until you resume it.',
      ),
    );
    await resume.trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual(['resumeAgent', { agent_id: 'g1' }]);
    row = listRows(wrapper)[1]!;
    expect(row.find('.row-title').text()).toBe('Triage bot');
    expect(document.activeElement).toBe(row.get('button[aria-label="Pause Triage bot"]').element);
    wrapper.unmount();
  });

  it('shows an agent the server reports as paused', async () => {
    fakeServer({ pausedAt: '2026-12-20T10:00:00Z' });
    const { wrapper } = await open();
    expect(listRows(wrapper)[1]!.find('.row-title').text()).toBe('Triage bot Paused');
    wrapper.unmount();
  });

  it('edits an agent, sending only what changed', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Edit Triage bot"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Edit Triage bot');
    const name = dialog.findAll<HTMLInputElement>('input')[0]!;
    expect(name.element.value).toBe('Triage bot');
    await dialog.get('input[value="auto_low_risk"]').setValue(true);
    await dialog.get('input[value="items:propose"]').setValue(false);
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Save changes')!
      .trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual([
      'updateAgent',
      {
        agent_id: 'g1',
        fields: { autonomy_level: 'auto_low_risk', granted_scopes: ['items:read'] },
      },
    ]);
    expect(listRows(wrapper)[1]!.text()).toContain('Owner: Jana. Apply low-risk changes');
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('lets a member only remove what an admin granted', async () => {
    const calls = fakeServer({ elevated: true });
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Edit Watcher"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('only an admin can add scopes');
    expect(dialog.get<HTMLInputElement>('input[value="auto"]').element.checked).toBe(true);
    expect(dialog.get<HTMLInputElement>('input[value="confidential:read"]').element.disabled).toBe(
      false,
    );
    expect(dialog.get<HTMLInputElement>('input[value="items:write"]').element.disabled).toBe(true);
    await dialog.get('input[value="confidential:read"]').setValue(false);
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Save changes')!
      .trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual([
      'updateAgent',
      { agent_id: 'g3', fields: { granted_scopes: ['items:read'] } },
    ]);
    wrapper.unmount();
  });

  it('says why the server refused', async () => {
    fakeServer({ reject: 'agent.grant_not_allowed' });
    const { wrapper } = await open();
    await wrapper.findAll('main form input')[0]!.setValue('Docs helper');
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toContain('Only owners and admins');
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows what each agent did in the last 30 days', async () => {
    fakeServer();
    const { wrapper } = await open();
    await flush();
    const rows = listRows(wrapper);
    expect(rows[1]!.text()).toContain('Last 30 days: 15 proposals, 1 change applied directly.');
    expect(rows[1]!.text()).toContain(
      '75% of its reviewed proposals were approved, half of them within 2 hours.',
    );
    // No numbers where they couldn't be read.
    expect(rows[0]!.text()).not.toContain('Last 30 days');
    wrapper.unmount();
  });

  it('explains agents when there are none yet', async () => {
    fakeServer({ none: true });
    const { wrapper } = await open();
    const empty = wrapper.get('main .empty-state');
    expect(empty.get('h3').text()).toBe('No agents yet');
    expect(empty.get('p').text()).toContain('Agents work through the same API as you');
    wrapper.unmount();
  });

  it('is not offered without a server', async () => {
    const { wrapper } = await mountApp({ path: '/projects' });
    expect(wrapper.find('header nav a[href="/agents"]').exists()).toBe(false);
    wrapper.unmount();
  });
});
