import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Automation } from '../connection/config.ts';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const PROJECT = { id: 'p1', key: 'SUP', name: 'Support' };
const base: Omit<Automation, 'id' | 'name' | 'project_id'> = {
  enabled: true,
  trigger: { event: 'comment.created' },
  actions: [{ name: 'setStatus', version: 1, args: { item_id: '@item', status_id: 's1' } }],
  run_as_actor_id: 'a1',
  disabled_reason: null,
  last_failure: null,
  version: 1,
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
};
const REOPEN: Automation = { ...base, id: 'r1', name: 'Reopen on reply', project_id: 'p1' };
const TRIAGE: Automation = {
  ...base,
  id: 'r2',
  name: 'Triage',
  project_id: null,
  enabled: false,
  trigger: { event: 'item.created' },
  actions: [{ name: 'addComment', version: 1, args: { item_id: '@item', body_md: 'Hi' } }],
  disabled_reason: 'failing',
  last_failure: { at: '2026-12-06T08:00:00Z', reason_key: 'automation.agent_disabled', action: 0 },
};

function config(automations: Automation[]) {
  return {
    config_version: 3,
    settings: { default_locale: 'en', timezone: 'UTC', week_starts_on: 'monday' },
    projects: [
      {
        project: PROJECT,
        statuses: [{ id: 's1', name: 'Waiting on us', category: 'todo' }],
        labels: [],
        cycles: [],
        releases: [],
        member_actor_ids: [],
      },
    ],
    teams: [],
    views: [],
    fields: [],
    automations,
    apps: [],
  };
}

function fakeServer(role: string, automations: Automation[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = String(input);
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (path === '/v1/me') return json({ actor: { id: 'a1', kind: 'human' }, scopes: [], role });
      if (path === '/v1/config') return json(config(automations));
      return new Response(null, { status: 404 });
    }),
  );
}

async function open(path = '/automations') {
  const mounted = await mountApp({
    path,
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

describe('AutomationsView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetMeForTests();
    document.body.innerHTML = '';
  });

  it('lists automations by scope, each as a sentence', async () => {
    fakeServer('member', [REOPEN, TRIAGE]);
    const { wrapper } = await open();
    expect(wrapper.findAll('.scope h2').map((h) => h.text())).toEqual(['Every project', 'Support']);
    const rows = wrapper.findAll('.rule');
    expect(rows.map((row) => row.get('h3').text())).toEqual(['Triage', 'Reopen on reply']);
    expect(rows[1]!.get('.sentence').text()).toBe(
      'When a comment is added: set status to Waiting on us.',
    );
    expect(rows[1]!.get('.state').text()).toBe('On');
    expect(rows[0]!.get('.state').text()).toBe('Off');
  });

  it('says why a rule was turned off', async () => {
    fakeServer('member', [TRIAGE]);
    const { wrapper } = await open();
    const failure = wrapper.get('.rule.failing .failure').text();
    expect(failure).toContain('Turned off after repeated failures.');
    expect(failure).toContain(
      'Last run failed: The Automations agent of the person it runs for is turned off.',
    );
    expect(failure).toContain('Step 1: add a comment.');
  });

  it('narrows to one project', async () => {
    fakeServer('admin', [REOPEN, TRIAGE]);
    const { wrapper } = await open('/automations?project=SUP');
    expect(wrapper.findAll('.rule h3').map((h) => h.text())).toEqual(['Reopen on reply']);
    expect(wrapper.get('.scope-link a').text()).toBe('All automations');
  });

  it('shows an example when there are none', async () => {
    fakeServer('admin', []);
    const { wrapper } = await open();
    expect(wrapper.get('.empty-state h2').text()).toBe('No automations yet');
  });

  it('is not found for guests', async () => {
    fakeServer('guest', [REOPEN]);
    const { wrapper } = await open();
    expect(wrapper.find('.rule').exists()).toBe(false);
  });
});
