import { describe, expect, it, vi } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';

const ACCOUNT = {
  account: { host: 'acme.test', actorId: 'me' },
  signOut: async () => 'x',
} as never;

const status = (id: string, nameKey: string, position: number) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key: nameKey, name: null, category: 'todo', position },
});
const proposal = (id: string, name: string, args: Record<string, unknown>, itemId = 'i1') => ({
  kind: 'proposal',
  record: {
    id,
    project_id: 'p1',
    item_id: itemId,
    proposer_actor_id: 'bot',
    on_behalf_of_actor_id: 'me',
    mutation: { name, version: 1, args },
    status: 'open',
    created_at: new Date().toISOString(),
  },
});

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  status('s1', 'status.todo', 0),
  status('s2', 'status.done', 1),
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Fix login',
      status_id: 's1',
      priority: 3,
      assignee_actor_id: null,
      due_on: null,
      version: 1,
    },
  },
  { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' } },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'bot', kind: 'agent', display_name: 'Triage bot' } },
  proposal('pr1', 'setStatus', { item_id: 'i1', status_id: 's2' }),
  proposal('pr2', 'assign', { item_id: 'i1', assignee_actor_id: 'me' }),
  proposal('pr3', 'updateItemFields', {
    item_id: 'i1',
    fields: { title: 'Fix the login page', priority: 1, due_on: '2027-01-15' },
  }),
  proposal('pr4', 'addLabel', { item_id: 'i1', label_id: 'l1' }),
  proposal('pr5', 'createItem', { project_id: 'p1', title: 'Add tests' }, ''),
];

describe('ProposalChanges', () => {
  it('shows each proposed change with the value now and the proposed one', async () => {
    const { wrapper } = await mountApp({
      path: '/inbox',
      records: RECORDS as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const spoken = (id: string) =>
      wrapper
        .findAll(`[data-proposal="${id}"] .changes li .mb-visually-hidden`)
        .map((line) => line.text());
    expect(spoken('pr1')).toEqual(['Status: To do to Done']);
    expect(spoken('pr2')).toEqual(['Assignee: Jana']);
    // A field update with several changes lets the reviewer choose which to keep.
    expect(spoken('pr3')).toEqual([
      'Include: Title: Fix login to Fix the login page',
      'Include: Priority: Medium to Urgent',
      'Include: Due: Jan 15, 2027',
    ]);
    expect(spoken('pr4')).toEqual(['Labels: Bug']);
    expect(spoken('pr5')).toEqual(['Title: Add tests']);

    const shown = wrapper.get('[data-proposal="pr1"] .changes .line');
    expect(shown.attributes('aria-hidden')).toBe('true');
    expect(shown.get('del').text()).toBe('To do');
    expect(shown.get('ins').text()).toBe('Done');
    wrapper.unmount();
  });

  it('approves only the changes the reviewer keeps', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/inbox',
      records: RECORDS as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const card = () => wrapper.get('[data-proposal="pr3"]');
    const boxes = () => card().findAll('.changes input[type="checkbox"]');
    expect(boxes().map((box) => (box.element as HTMLInputElement).checked)).toEqual([
      true,
      true,
      true,
    ]);
    // Other proposals change one thing, so there is nothing to choose.
    expect(wrapper.findAll('[data-proposal="pr1"] .changes input')).toHaveLength(0);

    await boxes()[1]!.setValue(false);
    const approve = card().get('[data-approve]');
    expect(approve.text()).toContain('Approve 2 of 3');
    await approve.trigger('click');
    await vi.waitFor(() =>
      expect(engine.pendingMutations.at(-1)).toMatchObject({
        name: 'approveProposal',
        args: {
          proposal_id: 'pr3',
          args: { item_id: 'i1', fields: { title: 'Fix the login page', due_on: '2027-01-15' } },
        },
      }),
    );
    const sent = engine.pendingMutations.at(-1)!.args as { args: { fields: object } };
    expect(Object.keys(sent.args.fields)).toEqual(['title', 'due_on']);
    wrapper.unmount();
  });

  it('asks for at least one change before approving', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/inbox',
      records: RECORDS as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const card = () => wrapper.get('[data-proposal="pr3"]');
    for (const box of card().findAll('.changes input[type="checkbox"]')) await box.setValue(false);
    const approve = card().get('[data-approve]');
    expect(approve.attributes('aria-disabled')).toBe('true');
    const hint = card().get('.none');
    expect(hint.text()).toBe('Choose at least one change to approve, or reject the proposal.');
    expect(approve.attributes('aria-describedby')).toBe(hint.attributes('id'));
    const before = engine.pendingMutations.length;
    await approve.trigger('click');
    await card().trigger('keydown', { key: 'y' });
    expect(engine.pendingMutations).toHaveLength(before);
    wrapper.unmount();
  });
});
