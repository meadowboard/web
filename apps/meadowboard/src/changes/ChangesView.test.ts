import type { SyncEvent } from '@meadowboard/sync-core';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ChangeSet, ChangeSetPreview } from '../connection/change-sets.ts';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';
import schema from './config-schema.fixture.json';
import { resetOpenChangesForTests, waitingFor } from './open-changes.ts';

const P1 = '0193c9e2-0000-7000-8000-000000000201';

function changeSet(overrides: Partial<ChangeSet>): ChangeSet {
  return {
    id: 'cs1',
    title: 'Set up a support desk',
    rationale_md: 'Support asked for **one place** for tickets.',
    author_actor_id: 'agent-1',
    on_behalf_of_actor_id: 'a2',
    status: 'open',
    steps: [
      {
        name: 'createLabel',
        version: 1,
        args: { label_id: 'l1', project_id: P1, name: 'Billing' },
      },
      {
        name: 'updateWorkspaceSettings',
        version: 1,
        args: { fields: { timezone: 'Europe/Prague' } },
      },
    ],
    aliases: {},
    applied_by_actor_id: null,
    applied_at: null,
    applied_config_version: null,
    reverts_change_set_id: null,
    inverse_steps: null,
    created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    updated_at: new Date().toISOString(),
    version: 1,
    ...overrides,
  };
}

const OPEN = [
  changeSet({}),
  changeSet({ id: 'cs2', title: 'Mine', author_actor_id: 'a1', on_behalf_of_actor_id: null }),
];
const APPLIED = [
  changeSet({
    id: 'cs3',
    title: 'Add a priority field',
    status: 'applied',
    applied_by_actor_id: 'a1',
  }),
];

function preview(rejectLabel = false): ChangeSetPreview {
  return {
    change_set_id: 'cs1',
    config_version: 7,
    ok: !rejectLabel,
    steps: [
      {
        index: 0,
        name: 'createLabel',
        status: rejectLabel ? 'rejected' : 'ok',
        reason_key: rejectLabel ? 'label.name_taken' : null,
        detail: null,
        irreversible: false,
        items_affected: 0,
        effects: [],
      },
      {
        index: 1,
        name: 'updateWorkspaceSettings',
        status: 'ok',
        reason_key: null,
        detail: null,
        irreversible: false,
        items_affected: 0,
        effects: [
          {
            type: 'settings.updated',
            subject: { kind: 'settings', id: 'w' },
            payload: { settings: {}, changes: { timezone: { from: 'UTC', to: 'Europe/Prague' } } },
          },
        ],
      },
    ],
  };
}

function fakeServer(role: 'owner' | 'member' = 'owner', previews = [preview()]) {
  const paths: string[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = String(input);
      paths.push(path);
      if (path === '/v1/me') return json({ actor: { id: 'a1', kind: 'human' }, scopes: [], role });
      if (path.startsWith('/v1/change-sets?')) {
        const status = new URL(path, 'http://x').searchParams.get('status');
        const sets =
          status === 'applied' ? APPLIED : status === 'open' && role === 'owner' ? OPEN : [];
        return json({ change_sets: sets, next_cursor: null });
      }
      if (path === '/v1/change-sets/cs1') return json(OPEN[0]);
      if (path === '/v1/change-sets/cs1/preview') {
        paths.push('preview');
        return json(previews.length > 1 ? previews.shift() : previews[0]);
      }
      if (path === '/v1/change-sets/gone')
        return json({ reason_key: 'change_set.not_found', status: 404 }, 404);
      if (path === '/v1/config/schema') return json(schema);
      if (path === '/v1/config') return new Response(null, { status: 503 });
      return new Response(null, { status: 404 });
    }),
  );
  return paths;
}

async function open(path: string) {
  const mounted = await mountApp({
    path,
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
    records: [
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Jana' } },
      { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Petr' } },
      { kind: 'actor', record: { id: 'agent-1', kind: 'agent', display_name: 'Setup agent' } },
      { kind: 'project', record: { id: P1, key: 'WEB', name: 'Website' } },
    ],
  });
  for (let i = 0; i < 4; i++) await flush();
  return mounted;
}

function configEvent(seq: number): SyncEvent {
  return {
    seq,
    id: `e${seq}`,
    type: 'automation.updated',
    schema_version: 1,
    workspace_id: 'w',
    occurred_at: '2026-12-06T12:00:00Z',
    actor: { id: 'a1', kind: 'human' },
    subject: { kind: 'automation', id: 'au1' },
    payload: {},
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetMeForTests();
  resetOpenChangesForTests();
});

describe('waitingFor', () => {
  it('counts the open sets that someone else drafted', () => {
    expect(waitingFor(OPEN, 'a1')).toBe(1);
    expect(waitingFor(OPEN, 'a2')).toBe(1);
    expect(waitingFor(OPEN, 'a3')).toBe(2);
  });
});

describe('ChangesView', () => {
  it('lists waiting change sets with who drafted them, and counts them in the sidebar', async () => {
    fakeServer();
    const { wrapper } = await open('/changes');
    expect(wrapper.get('h1').text()).toBe('Changes');
    const rows = wrapper.findAll('.sets a');
    expect(rows.map((r) => r.get('.title').text())).toEqual(['Set up a support desk', 'Mine']);
    expect(rows[0]!.get('.meta').text()).toBe('Setup agent for Petr · 2 changes · 5 minutes ago');
    expect(rows[0]!.attributes('href')).toBe('/changes/cs1');
    expect(wrapper.get('[role="tab"][aria-selected="true"]').text()).toBe('Waiting (2)');
    const link = wrapper.get('nav a[href="/changes"]');
    expect(link.text()).toContain('1 waiting for review');
    wrapper.unmount();
  });

  it('moves between change sets with J and K', async () => {
    fakeServer();
    const { wrapper } = await open('/changes');
    const rows = wrapper.findAll('.sets a').map((r) => r.element);
    const press = async (key: string) => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await flush();
    };
    await press('j');
    expect(document.activeElement).toBe(rows[0]);
    await press('j');
    expect(document.activeElement).toBe(rows[1]);
    await press('j');
    expect(document.activeElement).toBe(rows[1]);
    await press('k');
    expect(document.activeElement).toBe(rows[0]);
    wrapper.unmount();
  });

  it('shows applied change sets on their own tab', async () => {
    fakeServer();
    const { wrapper } = await open('/changes?status=applied');
    expect(wrapper.findAll('.sets .title').map((t) => t.text())).toEqual(['Add a priority field']);
    expect(wrapper.find('.sets').text()).toContain('Applied by Jana');
    wrapper.unmount();
  });

  it('explains an empty tab', async () => {
    fakeServer();
    const { wrapper } = await open('/changes?status=discarded');
    expect(wrapper.get('.empty-state h2').text()).toBe('Nothing discarded');
    wrapper.unmount();
  });

  it('hides the sidebar entry from members with nothing waiting', async () => {
    fakeServer('member');
    resetOpenChangesForTests();
    const { wrapper } = await open('/');
    expect(wrapper.find('nav a[href="/changes"]').exists()).toBe(false);
    wrapper.unmount();
  });
});

describe('ChangeSetView', () => {
  it('describes the steps in words, without a preview', async () => {
    fakeServer();
    const { wrapper } = await open('/changes/cs1');
    expect(wrapper.get('h1').text()).toBe('Set up a support desk');
    expect(wrapper.get('.status').text()).toBe('Waiting for review');
    expect(wrapper.get('.byline').text()).toBe('Drafted by Setup agent for Petr · 5 minutes ago');
    expect(wrapper.get('.why').text()).toContain('one place');
    expect(wrapper.get('.summary').text()).toBe('Adds 1 label. Changes 1 workspace setting.');
    expect(wrapper.text()).toContain('Billing');
    wrapper.unmount();
  });

  it('previews the set and shows the old and new values', async () => {
    fakeServer();
    const { wrapper } = await open('/changes/cs1');
    expect(wrapper.find('.mb-diff').text()).toContain('UTC');
    expect(wrapper.find('.problems').exists()).toBe(false);
    expect(wrapper.get('.state').text()).toBe('Checked against the workspace as it is now.');
    wrapper.unmount();
  });

  it('lists steps that cannot be applied first, and each one leads to its entry', async () => {
    fakeServer('owner', [preview(true)]);
    const { wrapper } = await open('/changes/cs1');
    const problems = wrapper.get('[role="group"].problems');
    expect(problems.get('h2').text()).toBe('1 step can’t be applied');
    expect(problems.get('li').text()).toContain(
      'Billing The project already has a label with this name.',
    );
    await problems.get('a').trigger('click');
    expect(document.activeElement?.textContent).toBe('Billing');
    expect(wrapper.get('.state').text()).toBe(
      '1 step can’t be applied. Remove it or discard the change set.',
    );
    wrapper.unmount();
  });

  it('previews again a second after the workspace configuration changes', async () => {
    const paths = fakeServer('owner', [preview(), preview(true)]);
    const { wrapper, engine } = await open('/changes/cs1');
    expect(paths.filter((p) => p === 'preview')).toHaveLength(1);
    vi.useFakeTimers();
    await engine.applyEvents([configEvent(2)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.get('.state').text()).toBe('The workspace changed. Checking again…');
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await flush();
    expect(paths.filter((p) => p === 'preview')).toHaveLength(2);
    expect(wrapper.find('.problems').exists()).toBe(true);
    wrapper.unmount();
  });

  it('shows not found for a change set that does not exist', async () => {
    fakeServer();
    const { wrapper } = await open('/changes/gone');
    expect(wrapper.find('.change-set').exists()).toBe(false);
    wrapper.unmount();
  });
});
