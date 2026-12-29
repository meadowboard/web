import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const actors = [
  { id: 'a1', kind: 'human', display_name: 'Jana' },
  { id: 'a2', kind: 'human', display_name: 'Ada' },
  { id: 'a3', kind: 'agent', display_name: 'Triage bot' },
  { id: 'a4', kind: 'human', display_name: 'Petr' },
  // A kind only a newer server knows: never offered.
  { id: 'a5', kind: 'future_kind', display_name: 'Robin' },
  // Someone whose data was erased: never offered either.
  { id: 'a6', kind: 'human', display_name: 'Erased person', erased: true },
];

const records = (fields: Record<string, unknown> = { confidential: true }) => [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  ...actors.map((record) => ({ kind: 'actor', record })),
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Fix the leak',
      status_id: 's1',
      rank: 'a',
      priority: 0,
      assignee_actor_id: 'a4',
      version: 1,
      ...fields,
    },
  },
];

type Call = { path: string; method: string; body?: { name: string; args: { actor_id: string } } };

/** A fake server holding the item's access grants. */
function fakeServer(options: { reject?: string; forbidden?: boolean } = {}) {
  const calls: Call[] = [];
  let granted = [actors[2]!];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, method, body });
      if (path.startsWith('/v1/actors?')) {
        if (options.forbidden) return json({ reason_key: 'permission.scope_missing' }, 403);
        return json({ actors: granted, next_cursor: null });
      }
      if (path === '/v1/mutations' && body.name.endsWith('ItemAccess')) {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        if (body.name === 'grantItemAccess')
          granted = [...granted, actors.find((a) => a.id === body.args.actor_id)!];
        else granted = granted.filter((a) => a.id !== body.args.actor_id);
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

async function open(fields?: Record<string, unknown>, withAccount = true) {
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records(fields) as never[],
    ...(withAccount ? { account: account as never } : {}),
  });
  await flush();
  await flush();
  return mounted;
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const names = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper.findAll('.access .entry .name').map((n) => n.text());

describe('ItemAccess', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists who was given access, gives someone access, and takes it away', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    expect(calls.some((c) => c.path.includes('/v1/actors?item=i1'))).toBe(true);
    expect(wrapper.get('.access h3').text()).toBe('Who else can see it');
    expect(names(wrapper)).toEqual(['Triage bot Agent']);
    // The assignee can always see it, so they aren't offered.
    const options = wrapper.findAll('.access select option').map((o) => o.text());
    expect(options).toEqual(['Choose someone', 'Ada', 'Jana']);

    await wrapper.get('.access select').setValue('a2');
    await wrapper.get('.access form').trigger('submit');
    await flush();
    await flush();
    expect(calls.find((c) => c.body?.name === 'grantItemAccess')!.body!.args).toEqual({
      item_id: 'i1',
      actor_id: 'a2',
    });
    expect(names(wrapper)).toEqual(['Ada', 'Triage bot Agent']);
    await vi.waitFor(() => expect(liveText()).toBe('Ada can now see this item.'));

    await wrapper.findAll('.access .entry button')[0]!.trigger('click');
    await flush();
    await flush();
    expect(calls.find((c) => c.body?.name === 'revokeItemAccess')!.body!.args).toEqual({
      item_id: 'i1',
      actor_id: 'a2',
    });
    expect(names(wrapper)).toEqual(['Triage bot Agent']);
    // Focus moves to the next Remove button.
    expect(document.activeElement?.textContent).toContain('Triage bot');
    wrapper.unmount();
  });

  it('explains a rejected change', async () => {
    fakeServer({ reject: 'item.confidential_not_allowed' });
    const { wrapper } = await open();
    await wrapper.findAll('.access .entry button')[0]!.trigger('click');
    await flush();
    await flush();
    expect(wrapper.get('.access [role="alert"]').text()).toBe(
      'Only owners, admins and people who can see this item can change who has access.',
    );
    expect(names(wrapper)).toEqual(['Triage bot Agent']);
    wrapper.unmount();
  });

  it('says so when the list cannot be read', async () => {
    fakeServer({ forbidden: true });
    const { wrapper } = await open();
    expect(wrapper.get('.access').text()).toContain("Who has access couldn't be loaded.");
    expect(wrapper.find('.access form').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows for an embargoed item, but not for an unrestricted one or without an account', async () => {
    fakeServer();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    let { wrapper } = await open({ confidential: false, embargo_until: future });
    expect(wrapper.find('.access .entry').exists()).toBe(true);
    wrapper.unmount();

    const calls = fakeServer();
    ({ wrapper } = await open({ confidential: false }));
    expect(wrapper.find('.access h3').exists()).toBe(false);
    wrapper.unmount();
    ({ wrapper } = await open({ confidential: true }, false));
    expect(wrapper.find('.access h3').exists()).toBe(false);
    expect(calls.some((c) => c.path.includes('item='))).toBe(false);
    wrapper.unmount();
  });
});
