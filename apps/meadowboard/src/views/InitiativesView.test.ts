import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'APP', name: 'Mobile app', archived_at: null } },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Ana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Ben' } },
  { kind: 'actor', record: { id: 'g1', kind: 'agent', display_name: 'Planner' } },
  { kind: 'actor', record: { id: 'x1', kind: 'app', display_name: 'Files' } },
];

const initiative = (
  id: string,
  name: string,
  status: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name,
  description_md: '',
  status,
  lead_actor_id: null,
  target_on: null,
  project_ids: [],
  version: 1,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  ...extra,
});

type Call = { path: string; body?: { name: string; args: Record<string, unknown> } };

function fakeServer(options: { initiatives?: unknown[]; reject?: string; offline?: boolean } = {}) {
  const calls: Call[] = [];
  const initiatives = options.initiatives ?? [
    initiative('n1', 'Launch in Germany', 'active', {
      lead_actor_id: 'a2',
      target_on: '2027-03-31',
      project_ids: ['p1', 'p2'],
    }),
    initiative('n2', 'Mobile apps', 'planned', { project_ids: ['p2'] }),
    initiative('n3', 'Old site', 'completed'),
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
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, body });
      if (options.offline) throw new TypeError('offline');
      const url = new URL(path, 'https://acme.test');
      if (url.pathname === '/v1/initiatives') return json({ initiatives });
      if (url.pathname === '/v1/projects')
        return json({
          projects: [],
          latest_updates: [
            { project_id: 'p1', health: 'on_track' },
            { project_id: 'p2', health: 'at_risk' },
          ],
          next_cursor: null,
        });
      if (url.pathname === '/v1/me') return json({ actor_id: 'me', role: 'member' });
      if (url.pathname === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        if (body.name === 'createInitiative')
          initiatives.push(initiative(body.args.initiative_id, body.args.name, body.args.status));
        return json({ status: 'applied', seq: 3 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

let mounted: { unmount: () => void } | undefined;

async function open(signedIn = true) {
  const result = await mountApp({
    path: '/initiatives',
    records: RECORDS as never[],
    actorId: 'me',
    ...(signedIn
      ? {
          account: {
            account: { host: 'acme.test', actorId: 'me' },
            signOut: async () => 'signed-out',
          } as never,
        }
      : {}),
  });
  await flush();
  await flush();
  mounted = result.wrapper;
  return result;
}

const main = () => document.querySelector('main')!;
const row = (id: string) => document.querySelector(`[data-initiative="${id}"]`);
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const creates = (calls: Call[]) =>
  calls.filter((c) => c.body?.name === 'createInitiative').map((c) => c.body!.args);
const dialog = () => document.querySelector('dialog');

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  resetMeForTests();
});

describe('InitiativesView', () => {
  it('groups initiatives by status, active first', async () => {
    fakeServer();
    await open();
    expect([...main().querySelectorAll('section h2')].map((h) => h.textContent?.trim())).toEqual([
      'Active 1',
      'Planned 1',
      'Completed 1',
    ]);
  });

  it('shows the worst health of its projects, its lead, target and project count', async () => {
    fakeServer();
    await open();
    const launch = row('n1')!.textContent!;
    expect(launch).toContain('Launch in Germany');
    expect(launch).toContain('At risk');
    expect(launch).toContain('2 projects');
    expect(launch).toContain('Led by Ben');
    expect(launch).toContain('Target Mar 31, 2027');
    expect(row('n3')!.textContent).toContain('No projects');
    expect(row('n3')!.querySelector('.health')).toBeNull();
  });

  it('says so when there are none yet', async () => {
    fakeServer({ initiatives: [] });
    await open();
    expect(main().textContent).toContain('No initiatives yet');
  });

  it('says so when the server can’t be reached', async () => {
    fakeServer({ offline: true });
    await open();
    expect(main().textContent).toContain("Initiatives can't be loaded");
    expect(main().textContent).not.toContain('New initiative');
  });

  it('asks to sign in without a server', async () => {
    fakeServer();
    await open(false);
    expect(main().textContent).toContain('Sign in to a server to see its initiatives.');
  });

  it('creates an initiative with a lead, a status and a target', async () => {
    const calls = fakeServer();
    const { wrapper, router } = await open();
    const start = wrapper.findAll('main button').find((b) => b.text() === 'New initiative')!;
    await start.trigger('click');
    await flush();
    expect(dialog()?.open).toBe(true);
    const leads = [...dialog()!.querySelectorAll('[data-initiative-lead] option')].map((o) =>
      o.textContent?.trim(),
    );
    expect(leads).toEqual(['No lead', 'Ana', 'Ben', 'Planner']);
    await wrapper.find('[data-initiative-name]').setValue('  Payments v2 ');
    await wrapper.find('[data-initiative-description]').setValue('Move to the new provider.');
    await wrapper.find('[data-initiative-status]').setValue('active');
    await wrapper.find('[data-initiative-lead]').setValue('g1');
    await wrapper.find('[data-initiative-target]').setValue('2027-06-30');
    await wrapper.find('dialog form').trigger('submit');
    await flush();
    await flush();
    expect(creates(calls)).toEqual([
      {
        initiative_id: expect.any(String),
        name: 'Payments v2',
        status: 'active',
        description_md: 'Move to the new provider.',
        lead_actor_id: 'g1',
        target_on: '2027-06-30',
      },
    ]);
    await vi.waitFor(() => expect(live()).toBe('Created the initiative Payments v2.'));
    const [created] = creates(calls);
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe(`/initiatives/${created!.initiative_id}`),
    );
  });

  it('sends only the name and status when nothing else is set', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper
      .findAll('main button')
      .find((b) => b.text() === 'New initiative')!
      .trigger('click');
    await wrapper.find('[data-initiative-name]').setValue('Payments v2');
    await wrapper.find('dialog form').trigger('submit');
    await flush();
    expect(creates(calls)).toEqual([
      { initiative_id: expect.any(String), name: 'Payments v2', status: 'planned' },
    ]);
  });

  it.each([
    ['', 'Enter a name.'],
    ['launch in germany', 'Another initiative already has this name.'],
  ])('refuses the name %j', async (name, message) => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper
      .findAll('main button')
      .find((b) => b.text() === 'New initiative')!
      .trigger('click');
    await wrapper.find('[data-initiative-name]').setValue(name);
    await wrapper.find('dialog form').trigger('submit');
    await flush();
    expect(creates(calls)).toEqual([]);
    const field = wrapper.find('[data-initiative-name]');
    expect(field.attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field.element);
    expect(dialog()?.textContent).toContain(message);
  });

  it('says why the server refused', async () => {
    fakeServer({ reject: 'initiative.limit_reached' });
    const { wrapper } = await open();
    await wrapper
      .findAll('main button')
      .find((b) => b.text() === 'New initiative')!
      .trigger('click');
    await wrapper.find('[data-initiative-name]').setValue('Payments v2');
    await wrapper.find('dialog form').trigger('submit');
    await flush();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      'The workspace has the most initiatives it can have. Delete one to add another.',
    );
  });
});
