import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { resetOpenChangesForTests } from '../changes/open-changes.ts';
import { resetWorkspaceNameForTests } from '../workspace-name.ts';
import { flush, mountApp } from '../test-utils.ts';

const PLAYBOOK = {
  id: 'core.support_desk',
  version: '1.0.0',
  name: 'Support desk',
  description: 'Tickets from customers.',
  questions: [],
  recommended_apps: [],
};

const DRAFT = {
  id: 'cs1',
  title: 'Support desk setup',
  author_actor_id: 'a1',
  on_behalf_of_actor_id: null,
  steps: [{}, {}, {}],
};

const CHAT = {
  role: 'chat',
  kind: 'anthropic',
  base_url: 'https://models.example.com/v1',
  model: 'big-model',
  has_api_key: true,
  updated_at: '2026-12-01T08:00:00Z',
};

function fakeServer(
  role: string,
  drafts: unknown[] = [],
  chat: unknown = null,
  workspaceLocale = 'en',
) {
  const asked: Record<string, unknown>[] = [];
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      if (path === '/v1/model-providers') return json({ chat, embeddings: null });
      if (path === '/v1/config')
        return json({
          config_version: 1,
          // Named, so the first run doesn't ask for the name (the e2e tests cover that).
          settings: { name: 'Acme', default_locale: workspaceLocale },
        });
      if (path === '/v1/assistant/setup') {
        asked.push(JSON.parse(init!.body as string));
        return json({
          message: { role: 'assistant', content: 'Drafted.' },
          change_set_id: null,
          tool_calls: 0,
          truncated: false,
        });
      }
      if (path === '/v1/me') return json({ actor: { id: 'a1', kind: 'human' }, scopes: [], role });
      if (path === '/v1/playbooks') return json({ playbooks: [PLAYBOOK] });
      if (path.startsWith('/v1/change-sets?'))
        return json({ change_sets: drafts, next_cursor: null });
      return new Response(null, { status: 404 });
    }),
  );
  return asked;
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
  resetWorkspaceNameForTests();
  vi.restoreAllMocks();
  sessionStorage.clear();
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
    expect(panel.get('.import a').text()).toBe(
      'Or bring your work over from Linear, Jira, Trello or Asana.',
    );
    expect(panel.get('.import a').attributes('href')).toBe('/export');
    wrapper.unmount();
  });

  it('stops saying the playbooks are loading once they are shown', async () => {
    fakeServer('admin', [], CHAT);
    const { wrapper } = await open('/projects');
    const panel = wrapper.get('[data-first-run]');
    expect(panel.find('a[href="/setup/playbooks/core.support_desk"]').exists()).toBe(true);
    expect(panel.text()).not.toContain('Loading playbooks');
    expect(panel.find('[aria-busy="true"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('offers a chat model when there is none', async () => {
    fakeServer('owner');
    const { wrapper } = await open('/projects');
    expect(wrapper.find('[data-first-run] textarea').exists()).toBe(false);
    expect(wrapper.get('.add-model a').attributes('href')).toBe('/models');
    wrapper.unmount();
  });

  it('with a chat model, hands the description to the assistant as its first message', async () => {
    const asked = fakeServer('admin', [], CHAT);
    const { wrapper, router } = await open('/projects');
    const panel = wrapper.get('[data-first-run]');
    expect(panel.get('label').text()).toBe('How does your team work?');
    expect(panel.text()).toContain('Sent to big-model at models.example.com');
    expect(panel.find('.add-model').exists()).toBe(false);

    await panel.get('form').trigger('submit');
    await flush();
    expect(panel.get('.error').text()).toBe(
      'Describe how your team works, or start from a playbook below.',
    );
    expect(panel.get('textarea').attributes('aria-invalid')).toBe('true');
    expect(router.currentRoute.value.name).toBe('projects');

    await panel.get('textarea').setValue('  We are a six-person agency.  ');
    await panel.get('form').trigger('submit');
    await vi.waitUntil(() => asked.length === 1);
    expect(router.currentRoute.value.name).toBe('setup-assistant');
    expect(asked[0]).toMatchObject({
      messages: [{ role: 'user', content: 'We are a six-person agency.' }],
    });
    // Opening the assistant again does not send it a second time.
    await router.push('/projects');
    await router.push('/setup/assistant');
    for (let i = 0; i < 4; i++) await flush();
    expect(asked).toHaveLength(1);
    wrapper.unmount();
  });

  it('says which language names are created in when it is not the one shown', async () => {
    fakeServer('owner', [], null, 'de');
    const { wrapper } = await open('/projects');
    const note = wrapper.get('[data-first-run] .language');
    expect(note.text()).toBe(
      'Names are created in German, the workspace’s language. Change the workspace language',
    );
    expect(note.get('a').attributes('href')).toBe('/general');
    wrapper.unmount();

    fakeServer('owner', [], null, 'en-GB');
    const same = await open('/projects');
    expect(same.wrapper.find('.language').exists()).toBe(false);
    same.wrapper.unmount();
  });

  it('offers the description on the Setup page too, second to a draft to continue', async () => {
    fakeServer('owner', [DRAFT], CHAT);
    const { wrapper } = await open('/setup');
    const section = wrapper.get('section[aria-labelledby="setup-describe"]');
    expect(section.get('h2').text()).toBe('Describe your work');
    expect(section.get('button[type="submit"]').classes()).toContain('mb-button--secondary');
    expect(wrapper.get('a[href="/changes/cs1"]').text()).toBe('Support desk setup');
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
    // Only owners and admins can import.
    expect(panel.find('.import').exists()).toBe(false);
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
