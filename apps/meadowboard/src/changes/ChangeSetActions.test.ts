import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ChangeSet, ChangeSetPreview } from '../connection/change-sets.ts';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';
import schema from './config-schema.fixture.json';
import { resetOpenChangesForTests } from './open-changes.ts';

const P1 = '0193c9e2-0000-7000-8000-000000000201';

type Mutation = { name: string; args: Record<string, unknown> };
type Answer = { status: number; body: Record<string, unknown> };

/**
 * A fake server with one open change set, drafted by an agent for Petr. Mutations answer from
 * `answers` in turn (the last one repeats) and are recorded in `mutations`.
 */
function fakeServer(
  options: {
    role?: 'owner' | 'member';
    caller?: string;
    risky?: boolean;
    answers?: Answer[];
    applied?: boolean;
    /** Change sets the list answers, newest first. */
    listed?: Partial<ChangeSet>[];
    source?: ChangeSet['source'];
  } = {},
) {
  const mutations: Mutation[] = [];
  const answers = options.answers ?? [{ status: 200, body: { status: 'applied', seq: 9 } }];
  let set: ChangeSet = {
    id: 'cs1',
    title: 'Set up a support desk',
    rationale_md: null,
    author_actor_id: 'agent-1',
    on_behalf_of_actor_id: 'a2',
    status: options.applied ? 'applied' : 'open',
    applied_by_actor_id: options.applied ? 'a1' : null,
    steps: [
      {
        name: 'createLabel',
        version: 1,
        args: { label_id: 'l1', project_id: P1, name: 'Billing' },
      },
      { name: 'deleteStatus', version: 1, args: { status_id: 's1', replacement_status_id: 's2' } },
    ],
    aliases: {},
    source: options.source ?? null,
    applied_at: options.applied ? '2026-12-01T08:00:00Z' : null,
    applied_config_version: null,
    reverts_change_set_id: null,
    inverse_steps: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    version: 1,
  };
  let configVersion = 7;
  const preview = (): ChangeSetPreview => ({
    change_set_id: 'cs1',
    config_version: configVersion,
    ok: true,
    steps: set.steps.map((step, index) => ({
      index,
      name: step.name,
      status: 'ok',
      reason_key: null,
      detail: null,
      irreversible: Boolean(options.risky) && index === 1,
      items_affected: options.risky && index === 1 ? 4 : 0,
      effects: [],
    })),
  });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      if (path === '/v1/me')
        return json({
          actor: { id: options.caller ?? 'a1', kind: 'human' },
          scopes: [],
          role: options.role ?? 'owner',
        });
      if (path.startsWith('/v1/change-sets?'))
        return json({ change_sets: options.listed ?? [], next_cursor: null });
      if (path === '/v1/change-sets/cs1') return json(set);
      if (path === '/v1/change-sets/cs1/preview') return json(preview());
      if (path.startsWith('/v1/change-sets/') && !path.endsWith('/preview'))
        return json({
          ...set,
          id: path.split('/').at(-1),
          title: `Revert: ${set.title}`,
          status: 'open',
          reverts_change_set_id: 'cs1',
        });
      if (path === '/v1/config/schema') return json(schema);
      if (path === '/v1/playbooks')
        return json({
          playbooks: [{ id: 'core.support_desk', version: '1.0.0', name: 'Support desk' }],
        });
      if (path === '/v1/mutations') {
        const body = JSON.parse(init!.body as string) as Mutation;
        mutations.push(body);
        const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
        if (answer.body.status === 'conflict') configVersion += 1;
        if (answer.body.status === 'applied') {
          set =
            body.name === 'applyChangeSet'
              ? { ...set, status: 'applied', applied_by_actor_id: 'a1', applied_at: set.updated_at }
              : body.name === 'updateChangeSet'
                ? {
                    ...set,
                    steps: (body.args.fields as Pick<ChangeSet, 'steps'>).steps,
                    version: set.version + 1,
                  }
                : { ...set, status: 'discarded' };
        }
        return json(answer.body, answer.status);
      }
      return new Response(null, { status: 404 });
    }),
  );
  return mutations;
}

async function open() {
  const mounted = await mountApp({
    path: '/changes/cs1',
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

const button = (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], name: RegExp) =>
  wrapper.findAll('.decision button').find((b) => name.test(b.text()))!;

afterEach(() => {
  vi.unstubAllGlobals();
  resetMeForTests();
  resetOpenChangesForTests();
  document.body.innerHTML = '';
});

describe('applying a change set', () => {
  it('applies with the version of the preview on screen and focuses the result', async () => {
    const mutations = fakeServer();
    const { wrapper } = await open();
    await button(wrapper, /^Apply 2 changes$/).trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(mutations).toHaveLength(1);
    expect(mutations[0]).toMatchObject({
      name: 'applyChangeSet',
      args: { change_set_id: 'cs1', expected_config_version: 7 },
    });
    expect(wrapper.get('.state').text()).toMatch(/^Applied by Jana · /);
    expect(document.activeElement).toBe(wrapper.get('.state').element);
    expect(wrapper.findAll('.decision button').map((b) => b.text())).toEqual(['Revert']);
    wrapper.unmount();
  });

  it('previews again after a conflict, says so and never applies again on its own', async () => {
    const mutations = fakeServer({
      answers: [
        { status: 200, body: { status: 'conflict', current: { config_version: 8 } } },
        { status: 200, body: { status: 'applied', seq: 9 } },
      ],
    });
    const { wrapper } = await open();
    await button(wrapper, /^Apply/).trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(mutations).toHaveLength(1);
    expect(wrapper.get('.state').text()).toBe(
      'The workspace changed while you were reviewing. Nothing was applied. This preview is new: check it and apply again.',
    );
    expect(document.activeElement).toBe(wrapper.get('.state').element);
    await button(wrapper, /^Apply/).trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(mutations.map((m) => m.args.expected_config_version)).toEqual([7, 8]);
    wrapper.unmount();
  });

  it('asks first when a step moves items or cannot be undone', async () => {
    const mutations = fakeServer({ risky: true });
    const { wrapper } = await open();
    await button(wrapper, /^Apply/).trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Apply 2 changes?');
    expect(dialog.findAll('.risks li').map((li) => li.text())).toHaveLength(2);
    expect(mutations).toEqual([]);
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Apply changes')!
      .trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(mutations).toHaveLength(1);
    wrapper.unmount();
  });

  it('moves between changes with J and K, and asks first on A and D', async () => {
    const mutations = fakeServer();
    const { wrapper } = await open();
    const press = async (key: string, target: EventTarget = document.body) => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await flush();
    };
    const subjects = wrapper.findAll('.subject').map((s) => s.element);
    expect(subjects.length).toBeGreaterThan(1);
    await press('j');
    expect(document.activeElement).toBe(subjects[0]);
    await press('j', document.activeElement!);
    expect(document.activeElement).toBe(subjects[1]);
    await press('k', document.activeElement!);
    expect(document.activeElement).toBe(subjects[0]);

    await press('a');
    const apply = wrapper.get('dialog[open]');
    expect(apply.text()).toContain('Apply 2 changes?');
    expect(apply.find('.risks').exists()).toBe(false);
    // Keys typed while a dialog is open do nothing else.
    await press('d', apply.element);
    expect(wrapper.findAll('dialog[open]')).toHaveLength(1);
    await apply
      .findAll('button')
      .find((b) => b.text() === 'Keep reviewing')!
      .trigger('click');
    await flush();

    await press('d');
    expect(wrapper.get('dialog[open]').text()).toContain('Discard “Set up a support desk”?');
    expect(mutations).toEqual([]);
    wrapper.unmount();
  });

  it('explains when the author may no longer draft changes', async () => {
    fakeServer({
      answers: [
        {
          status: 422,
          body: { status: 'rejected', reason_key: 'change_set.author_not_allowed' },
        },
      ],
    });
    const { wrapper } = await open();
    await button(wrapper, /^Apply/).trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(wrapper.get('.state').text()).toBe(
      'This can’t be applied because Setup agent can no longer draft changes. Discard it, or draft it again yourself.',
    );
    wrapper.unmount();
  });
});

describe('reverting a change set', () => {
  it('drafts a revert and opens it', async () => {
    const mutations = fakeServer({ applied: true });
    const { wrapper, router } = await open();
    await button(wrapper, /^Revert$/).trigger('click');
    for (let i = 0; i < 4; i++) await flush();
    expect(mutations).toHaveLength(1);
    expect(mutations[0]).toMatchObject({
      name: 'revertChangeSet',
      args: { change_set_id: 'cs1', title: 'Revert: Set up a support desk' },
    });
    const id = mutations[0]!.args.revert_change_set_id as string;
    expect(router.currentRoute.value.params.changeSetId).toBe(id);
    expect(wrapper.get('h1').text()).toBe('Revert: Set up a support desk');
    expect(wrapper.get('.reverts a').text()).toBe('Undoes “Set up a support desk”');
    // Deleting a status moved its items; bringing the status back does not.
    expect(wrapper.get('.items-note').text()).toBe(
      '“Set up a support desk” made 1 change that a revert can’t fully undo. Items it moved or changed stay as they are.',
    );
    wrapper.unmount();
  });

  it('links an applied change set to the one that reverts it', async () => {
    const revert = {
      id: 'cs9',
      title: 'Revert: Set up a support desk',
      reverts_change_set_id: 'cs1',
      created_at: '2026-12-01T09:00:00Z',
    };
    fakeServer({ applied: true, listed: [{ ...revert, status: 'applied' }] });
    const { wrapper } = await open();
    const link = wrapper.findAll('.reverts a').at(-1)!;
    expect(link.text()).toBe('Reverted by “Revert: Set up a support desk”');
    expect(link.attributes('href')).toBe('/changes/cs9');
    wrapper.unmount();

    fakeServer({ applied: true, listed: [{ ...revert, status: 'open' }] });
    const drafted = await open();
    expect(drafted.wrapper.get('.reverts a').text()).toBe(
      'A revert is drafted: “Revert: Set up a support desk”',
    );
    drafted.wrapper.unmount();
  });

  it('names the playbook it was drafted from and offers to change the answers while open', async () => {
    const source = {
      playbook_id: 'core.support_desk',
      playbook_version: '1.0.0',
      answers: { project_key: 'SUP' },
    };
    fakeServer({ source });
    const { wrapper } = await open();
    expect(wrapper.get('.source').text()).toBe(
      'Drafted from the Support desk playbook. Change answers',
    );
    expect(wrapper.get('.source a').attributes('href')).toBe(
      '/setup/playbooks/core.support_desk?changeSet=cs1',
    );
    wrapper.unmount();

    fakeServer({ source, applied: true });
    const applied = await open();
    expect(applied.wrapper.get('.source').text()).toBe('Drafted from the Support desk playbook.');
    expect(applied.wrapper.find('.source a').exists()).toBe(false);
    applied.wrapper.unmount();

    // A playbook the server no longer offers isn't named.
    fakeServer({ source: { ...source, playbook_id: 'core.gone' } });
    const gone = await open();
    expect(gone.wrapper.find('.source').exists()).toBe(false);
    gone.wrapper.unmount();
  });

  it('says when nothing can be undone', async () => {
    fakeServer({
      applied: true,
      answers: [
        { status: 422, body: { status: 'rejected', reason_key: 'change_set.nothing_to_revert' } },
      ],
    });
    const { wrapper } = await open();
    await button(wrapper, /^Revert$/).trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(wrapper.get('.state').text()).toBe('Nothing in this change set can be undone.');
    expect(document.activeElement).toBe(wrapper.get('.state').element);
    wrapper.unmount();
  });
});

describe('discarding a change set', () => {
  it('discards a draft made for the caller without asking', async () => {
    const mutations = fakeServer({ role: 'member', caller: 'a2' });
    const { wrapper } = await open();
    expect(wrapper.findAll('.decision button').map((b) => b.text())).toEqual(['Discard']);
    await button(wrapper, /^Discard$/).trigger('click');
    for (let i = 0; i < 3; i++) await flush();
    expect(mutations.map((m) => m.name)).toEqual(['discardChangeSet']);
    expect(wrapper.get('.state').text()).toMatch(/^Discarded /);
    wrapper.unmount();
  });

  it("asks before an admin discards someone else's draft", async () => {
    const mutations = fakeServer();
    const { wrapper } = await open();
    await button(wrapper, /^Discard$/).trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Discard “Set up a support desk”?');
    expect(dialog.text()).toContain('Setup agent drafted it. This can’t be undone.');
    expect(mutations).toEqual([]);
    wrapper.unmount();
  });
});

describe('removing a step', () => {
  const menuFor = (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], title: string) =>
    wrapper.findAll('.mb-diff__actions button').find((b) => b.text() === `More for ${title}`);

  it('removes a step, previews again and says how many changes are left', async () => {
    const mutations = fakeServer();
    const { wrapper } = await open();
    const menu = menuFor(wrapper, 'Billing')!;
    await menu.trigger('click');
    await flush();
    await wrapper
      .findAll('[role="menuitem"]')
      .find((i) => i.text() === 'Remove this step')!
      .trigger('click');
    for (let i = 0; i < 4; i++) await flush();
    expect(mutations).toEqual([
      expect.objectContaining({
        name: 'updateChangeSet',
        args: {
          change_set_id: 'cs1',
          fields: {
            steps: [
              {
                name: 'deleteStatus',
                version: 1,
                args: { status_id: 's1', replacement_status_id: 's2' },
              },
            ],
          },
        },
      }),
    ]);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Removed “Billing”. 1 change left.',
      ),
    );
    expect(menuFor(wrapper, 'Billing')).toBeUndefined();
    // The last step can't be removed; discarding the set does that.
    expect(wrapper.find('.mb-diff__actions button').exists()).toBe(false);
    wrapper.unmount();
  });

  it('is not offered to someone who may not change the set', async () => {
    fakeServer({ role: 'member', caller: 'a3' });
    const { wrapper } = await open();
    expect(wrapper.find('.mb-diff__actions button').exists()).toBe(false);
    wrapper.unmount();
  });
});
