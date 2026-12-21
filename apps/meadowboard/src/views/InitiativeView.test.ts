import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'APP', name: 'Mobile app', archived_at: null } },
  { kind: 'project', record: { id: 'p3', key: 'API', name: 'API', archived_at: null } },
  {
    kind: 'project',
    record: { id: 'p4', key: 'OLD', name: 'Old site', archived_at: '2026-11-01T00:00:00Z' },
  },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Ana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Ben' } },
];

const launch = () => ({
  id: 'n1',
  name: 'Launch in Germany',
  description_md: 'Ship **everything** in German.',
  status: 'active',
  lead_actor_id: 'a2',
  target_on: '2027-03-31',
  project_ids: ['p1', 'p2'],
  version: 1,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
});

type Call = { path: string; body?: { name: string; args: Record<string, unknown> } };

function fakeServer(options: { reject?: string } = {}) {
  const calls: Call[] = [];
  const initiatives = [launch(), { ...launch(), id: 'n2', name: 'Mobile apps', project_ids: [] }];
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
      const url = new URL(path, 'https://acme.test');
      if (url.pathname === '/v1/initiatives') return json({ initiatives });
      if (url.pathname === '/v1/projects')
        return json({
          projects: [],
          latest_updates: [{ project_id: 'p1', health: 'on_track' }],
          next_cursor: null,
        });
      if (url.pathname === '/v1/me') return json({ actor_id: 'me', role: 'member' });
      if (url.pathname === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        const args = body.args;
        const target = initiatives.find((i) => i.id === args.initiative_id);
        if (body.name === 'updateInitiative' && target) Object.assign(target, args.fields);
        if (body.name === 'addInitiativeProject' && target)
          target.project_ids = [...target.project_ids, args.project_id];
        if (body.name === 'removeInitiativeProject' && target)
          target.project_ids = target.project_ids.filter((p) => p !== args.project_id);
        if (body.name === 'deleteInitiative') initiatives.splice(initiatives.indexOf(target!), 1);
        return json({ status: 'applied', seq: 3 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

let mounted: { unmount: () => void } | undefined;

async function open(path = '/initiatives/n1') {
  const result = await mountApp({
    path,
    records: RECORDS as never[],
    actorId: 'me',
    account: {
      account: { host: 'acme.test', actorId: 'me' },
      signOut: async () => 'signed-out',
    } as never,
  });
  await flush();
  await flush();
  mounted = result.wrapper;
  return result;
}

const main = () => document.querySelector('main')!;
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const sent = (calls: Call[], name: string) =>
  calls.filter((c) => c.body?.name === name).map((c) => c.body!.args);
const projectRows = () =>
  [...main().querySelectorAll('[data-initiative-project]')].map((row) =>
    row.getAttribute('data-initiative-project'),
  );

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  resetMeForTests();
});

describe('InitiativeView', () => {
  it('shows the status, lead, target, description and projects with their health', async () => {
    fakeServer();
    await open();
    expect(main().querySelector('h1')?.textContent).toBe('Launch in Germany');
    expect([...main().querySelectorAll('dd')].map((d) => d.textContent?.trim())).toEqual([
      'Active',
      'Ben',
      'Mar 31, 2027',
    ]);
    expect(main().querySelector('.description strong')?.textContent).toBe('everything');
    expect(projectRows()).toEqual(['APP', 'WEB']);
    const web = main().querySelector('[data-initiative-project="WEB"]')!;
    expect(web.textContent).toContain('On track');
    expect(web.querySelector('a')?.getAttribute('href')).toBe('/projects/WEB/updates');
    expect(main().querySelector('[data-initiative-project="APP"]')?.textContent).toContain(
      'No update yet',
    );
  });

  it('shows not found for an initiative that does not exist', async () => {
    fakeServer();
    await open('/initiatives/nope');
    expect(main().querySelector('h1')?.textContent).not.toBe('Launch in Germany');
  });

  it('saves only what changed', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.find('[data-initiative-edit]').trigger('click');
    await flush();
    expect(document.activeElement?.hasAttribute('data-initiative-name')).toBe(true);
    await wrapper.find('[data-initiative-name]').setValue('Launch in DACH');
    await wrapper.find('main select').setValue('completed');
    await wrapper.find('form.edit').trigger('submit');
    await flush();
    await flush();
    expect(sent(calls, 'updateInitiative')).toEqual([
      { initiative_id: 'n1', fields: { name: 'Launch in DACH', status: 'completed' } },
    ]);
    expect(main().querySelector('h1')?.textContent).toBe('Launch in DACH');
    await vi.waitFor(() => expect(live()).toBe('Saved the initiative Launch in DACH.'));
    expect(document.activeElement?.hasAttribute('data-initiative-edit')).toBe(true);
  });

  it('refuses a name another initiative has', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.find('[data-initiative-edit]').trigger('click');
    await wrapper.find('[data-initiative-name]').setValue('MOBILE APPS');
    await wrapper.find('form.edit').trigger('submit');
    await flush();
    expect(sent(calls, 'updateInitiative')).toEqual([]);
    expect(wrapper.find('[data-initiative-name]').attributes('aria-invalid')).toBe('true');
  });

  it('adds a project that is not archived or in it yet', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const options = [...main().querySelectorAll('[data-initiative-add] option:not([disabled])')];
    expect(options.map((o) => o.textContent?.trim())).toEqual(['API']);
    await wrapper.find('[data-initiative-add]').setValue('p3');
    await wrapper.find('form.add').trigger('submit');
    await flush();
    await flush();
    expect(sent(calls, 'addInitiativeProject')).toEqual([
      { initiative_id: 'n1', project_id: 'p3' },
    ]);
    expect(projectRows()).toEqual(['API', 'APP', 'WEB']);
    await vi.waitFor(() => expect(live()).toBe('Added API.'));
  });

  it('removes a project and focuses the next one', async () => {
    const calls = fakeServer();
    await open();
    const remove = main().querySelector<HTMLButtonElement>(
      '[data-initiative-project="APP"] [data-initiative-remove]',
    )!;
    expect(remove.getAttribute('aria-label')).toBe('Remove Mobile app from the initiative');
    remove.click();
    await flush();
    await flush();
    expect(sent(calls, 'removeInitiativeProject')).toEqual([
      { initiative_id: 'n1', project_id: 'p2' },
    ]);
    expect(projectRows()).toEqual(['WEB']);
    expect(document.activeElement).toBe(
      main().querySelector('[data-initiative-project="WEB"] [data-initiative-remove]'),
    );
  });

  it('deletes the initiative after asking, then opens the list', async () => {
    const calls = fakeServer();
    const { wrapper, router } = await open();
    await wrapper
      .findAll('main button')
      .find((b) => b.text() === 'Delete')!
      .trigger('click');
    await flush();
    const dialog = document.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('Its projects stay as they are.');
    [...dialog.querySelectorAll('button')]
      .find((b) => b.textContent === 'Delete initiative')!
      .click();
    await flush();
    await flush();
    expect(sent(calls, 'deleteInitiative')).toEqual([{ initiative_id: 'n1' }]);
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('initiatives'));
  });

  it('says why the server refused a change', async () => {
    fakeServer({ reject: 'initiative.lead_not_member' });
    const { wrapper } = await open();
    await wrapper.find('[data-initiative-edit]').trigger('click');
    await wrapper.find('[data-initiative-name]').setValue('Launch in DACH');
    await wrapper.find('form.edit').trigger('submit');
    await flush();
    expect(wrapper.find('form.edit [role="alert"]').text()).toBe(
      'That lead is no longer in the workspace. Pick someone else.',
    );
  });
});
