import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ACCOUNT = {
  account: { host: 'acme.test', actorId: 'me' },
  signOut: async () => 'signed-out' as const,
};
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const proposal = (id: string, minutes: number, rest: Record<string, unknown>) => ({
  kind: 'proposal',
  record: {
    id,
    item_id: 'i1',
    proposer_actor_id: 'bot',
    status: 'open',
    created_at: minutesAgo(minutes),
    ...rest,
  },
});

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', 'todo', 0],
      ['s2', 'status.done', 'done', 1],
    ] as const
  ).map(([id, name_key, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name: null, category, position },
  })),
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', number: 1, title: 'Fix login', status_id: 's1' },
  },
  {
    kind: 'item',
    record: { id: 'i2', project_id: 'p1', number: 2, title: 'Add tests', status_id: 's1' },
  },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'bot', kind: 'agent', display_name: 'Triage bot' } },
  proposal('pr1', 5, {
    on_behalf_of_actor_id: 'me',
    mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's2' } },
    rationale_md: 'The fix is merged.',
  }),
  proposal('pr2', 10, {
    mutation: {
      name: 'updateItemFields',
      version: 1,
      args: { item_id: 'i1', fields: { title: 'Fix sign-in' } },
    },
  }),
  // Decided, and on another item: neither is shown.
  proposal('pr3', 20, {
    status: 'approved',
    mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's2' } },
  }),
  proposal('pr4', 20, {
    item_id: 'i2',
    mutation: { name: 'setStatus', version: 1, args: { item_id: 'i2', status_id: 's2' } },
  }),
];

const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

async function open(path = '/projects/WEB/items/i1') {
  return mountApp({ path, records: RECORDS, account: ACCOUNT as never });
}

describe('ItemProposals', () => {
  it("lists the item's open proposals, oldest first, with their changes and reasons", async () => {
    const { wrapper } = await open();
    const strip = wrapper.get('.item-proposals');
    expect(strip.get('h2').text()).toBe('2 proposed changes');
    const rows = strip.findAll('li[data-proposal]');
    expect(rows.map((row) => row.attributes('data-proposal'))).toEqual(['pr2', 'pr1']);
    expect(rows[0]!.get('.change').text()).toBe('Edit Fix login');
    expect(rows[1]!.get('.meta').text()).toBe('Proposed by Triage bot for Jana');
    expect(rows[1]!.text()).toContain('The fix is merged.');
    expect(rows[1]!.text()).toContain('Status: To do to Done');
    expect(strip.get('a').attributes('href')).toBe('/inbox');
    wrapper.unmount();
  });

  it('is not shown on an item without open proposals', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: RECORDS.filter((r) => r.kind !== 'proposal'),
      account: ACCOUNT as never,
    });
    expect(wrapper.get('h1').text()).toBe('Fix login');
    expect(wrapper.find('.item-proposals').exists()).toBe(false);
    wrapper.unmount();
  });

  it('approves a proposal and moves focus to the next one', async () => {
    const { wrapper, engine } = await open();
    const approve = () => wrapper.findAll('.item-proposals [data-approve]');
    await approve()[0]!.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['approveProposal', { proposal_id: 'pr2' }],
    ]);
    await vi.waitFor(() => expect(live()).toBe('Approved: Edit Fix login.'));
    expect(approve()).toHaveLength(1);
    expect(document.activeElement).toBe(approve()[0]!.element);
    wrapper.unmount();
  });

  it('rejects a proposal with the reason the reviewer gives', async () => {
    const { wrapper, engine } = await open();
    await wrapper
      .findAll('.item-proposals button')
      .find((b) => b.text().startsWith('Reject'))!
      .trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    const field = dialog.get('textarea');
    expect(document.activeElement).toBe(field.element);
    await field.setValue('Not yet.');
    await field.trigger('keydown', { key: 'Enter', ctrlKey: true });
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'rejectProposal',
      args: { proposal_id: 'pr2', reason_md: 'Not yet.' },
    });
    await vi.waitFor(() => expect(live()).toBe('Rejected: Edit Fix login.'));
    expect(wrapper.findAll('.item-proposals li[data-proposal]')).toHaveLength(1);

    // Undo reopens it, and focus goes back to its Approve button.
    [...document.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim().startsWith('Undo'))
      .at(-1)!
      .click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'reopenProposal',
      args: { proposal_id: 'pr2' },
    });
    const approve = wrapper.get('[data-proposal="pr2"] [data-approve]');
    expect(document.activeElement).toBe(approve.element);
    wrapper.unmount();
  });
});
