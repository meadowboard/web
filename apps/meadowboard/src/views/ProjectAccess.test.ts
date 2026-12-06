import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = (visibility = 'workspace') => [
  {
    kind: 'project',
    record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null, visibility },
  },
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Ada' } },
  { kind: 'actor', record: { id: 'a3', kind: 'agent', display_name: 'Triage bot' } },
];

type Call = { path: string; method: string; body?: { name: string; args: unknown } };

/** A fake server holding the project's members; `reject` rejects every mutation. */
function fakeServer(options: { reject?: string; offline?: boolean } = {}) {
  const calls: Call[] = [];
  let members = [{ id: 'a1', kind: 'human', display_name: 'Jana' }];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, method, body });
      if (options.offline) throw new TypeError('offline');
      if (path.startsWith('/v1/actors?')) return json({ actors: members, next_cursor: null });
      if (path === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        const actor = records().find((r) => r.record.id === body.args.actor_id)!.record;
        if (body.name === 'addProjectMember')
          members = [...members, actor as (typeof members)[number]];
        if (body.name === 'removeProjectMember')
          members = members.filter((m) => m.id !== body.args.actor_id);
        return json({ status: 'applied', seq: 9 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

const account = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out',
};

async function open(visibility?: string, withAccount = true) {
  const mounted = await mountApp({
    path: '/projects/WEB/settings',
    records: records(visibility) as never[],
    ...(withAccount ? { account: account as never } : {}),
  });
  await flush();
  await flush();
  return mounted;
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('ProjectAccess', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('changes who can see the project', async () => {
    fakeServer();
    const { wrapper, engine } = await open();
    const radios = wrapper.findAll('.access input[type="radio"]');
    expect(radios.map((r) => (r.element as HTMLInputElement).checked)).toEqual([
      true,
      false,
      false,
    ]);
    expect(wrapper.get(`label[for="${radios[1]!.attributes('id')}"]`).text()).toBe('Members only');
    await radios[1]!.setValue(true);
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateProject',
      args: { project_id: 'p1', fields: { visibility: 'private' } },
    });
    await vi.waitFor(() => expect(liveText()).toBe('Only members can now see Website.'));
    wrapper.unmount();
  });

  it('lists members by name and adds one, then removes one and moves focus', async () => {
    const calls = fakeServer();
    const { wrapper } = await open('private');
    expect(calls.some((c) => c.path.startsWith('/v1/actors?project=p1'))).toBe(true);
    expect(wrapper.findAll('.member .name').map((n) => n.text())).toEqual(['Jana']);
    const select = wrapper.get('[data-project-member-add]');
    expect(select.findAll('option:not([disabled])').map((o) => o.text())).toEqual([
      'Ada',
      'Triage bot (Agent)',
    ]);
    await select.setValue('a3');
    await wrapper.get('form.add').trigger('submit');
    await flush();
    await flush();
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({
      name: 'addProjectMember',
      args: { project_id: 'p1', actor_id: 'a3' },
    });
    expect(wrapper.findAll('.member .name').map((n) => n.text().replace(/\s+/g, ' '))).toEqual([
      'Jana',
      'Triage bot Agent',
    ]);
    await vi.waitFor(() => expect(liveText()).toBe('Added Triage bot to Website.'));

    await wrapper.findAll('.member button')[0]!.trigger('click');
    await flush();
    await flush();
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body).toMatchObject({
      name: 'removeProjectMember',
      args: { project_id: 'p1', actor_id: 'a1' },
    });
    expect(wrapper.findAll('.member .name').map((n) => n.text().replace(/\s+/g, ' '))).toEqual([
      'Triage bot Agent',
    ]);
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('Triage bot'));
    wrapper.unmount();
  });

  it('explains a refusal from the server', async () => {
    fakeServer({ reject: 'project.last_member' });
    const { wrapper } = await open('private');
    await wrapper.get('.member button').trigger('click');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'A private project needs at least one member. Add someone else first, or make the project visible to the workspace.',
    );
    expect(wrapper.findAll('.member')).toHaveLength(1);
    wrapper.unmount();
  });

  it('says when the members cannot be loaded', async () => {
    fakeServer({ offline: true });
    const { wrapper } = await open();
    expect(wrapper.text()).toContain("The members couldn't be loaded.");
    expect(wrapper.find('[data-project-member-add]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows only the visibility without a signed-in account', async () => {
    const calls = fakeServer();
    const { wrapper } = await open('workspace', false);
    expect(wrapper.findAll('.access input[type="radio"]')).toHaveLength(3);
    expect(wrapper.find('.access h3').exists()).toBe(false);
    expect(calls).toEqual([]);
    wrapper.unmount();
  });
});
