import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { resetOpenChangesForTests } from '../changes/open-changes.ts';
import { flush, mountApp } from '../test-utils.ts';

const PLAYBOOK = {
  id: 'core.support_desk',
  version: '1.0.0',
  name: 'Support desk',
  description: 'Tickets from customers.',
  questions: [],
  recommended_apps: [],
};

function fakeServer(role: string, drafts: unknown[] = []) {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = String(input);
      if (path === '/v1/me') return json({ actor: { id: 'a1', kind: 'human' }, scopes: [], role });
      if (path === '/v1/playbooks') return json({ playbooks: [PLAYBOOK] });
      if (path.startsWith('/v1/change-sets?'))
        return json({ change_sets: drafts, next_cursor: null });
      return new Response(null, { status: 404 });
    }),
  );
}

async function open(
  path: string,
  records: NonNullable<Parameters<typeof mountApp>[0]>['records'] = [],
) {
  const mounted = await mountApp({
    path,
    records,
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  for (let i = 0; i < 3; i++) await flush();
  return mounted;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetMeForTests();
  resetOpenChangesForTests();
  vi.restoreAllMocks();
});

describe('FirstRun', () => {
  it('offers owners and admins the playbooks and an empty project', async () => {
    fakeServer('owner');
    const { wrapper } = await open('/projects');
    const panel = wrapper.get('[data-first-run]');
    expect(panel.get('h2').text()).toBe('Set up your workspace');
    expect(panel.get('a[href="/setup/playbooks/core.support_desk"]').text()).toContain(
      'Support desk',
    );
    expect(panel.find('.empty-project button').exists()).toBe(true);
    wrapper.unmount();
  });

  it('puts a draft the person already has first', async () => {
    fakeServer('admin', [
      {
        id: 'cs1',
        title: 'Support desk setup',
        author_actor_id: 'a1',
        on_behalf_of_actor_id: null,
        steps: [{}, {}, {}],
      },
    ]);
    const { wrapper } = await open('/');
    expect(wrapper.get('[data-first-run] .continue').text()).toBe(
      'Continue: Support desk setup · 3 changes',
    );
    wrapper.unmount();
  });

  it('lets members draft a setup for review', async () => {
    fakeServer('member');
    const { wrapper } = await open('/projects');
    const panel = wrapper.get('[data-first-run]');
    expect(panel.get('h2').text()).toBe('No projects yet');
    expect(panel.get('a').attributes('href')).toBe('/setup');
    wrapper.unmount();
  });

  it('shows guests the plain empty text', async () => {
    fakeServer('guest');
    const { wrapper } = await open('/projects');
    expect(wrapper.find('[data-first-run]').exists()).toBe(false);
    expect(wrapper.text()).toContain('No projects yet');
    wrapper.unmount();
  });

  it('says setup needs a connection when offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fakeServer('owner');
    const { wrapper } = await open('/projects');
    expect(wrapper.get('[data-first-run]').text()).toContain('Setup needs a connection.');
    wrapper.unmount();
  });

  it('is not shown once a project exists', async () => {
    fakeServer('owner');
    const { wrapper } = await open('/projects', [
      { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website' } },
    ]);
    expect(wrapper.find('[data-first-run]').exists()).toBe(false);
    wrapper.unmount();
  });
});
