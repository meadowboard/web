import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ACCOUNT = {
  account: { host: 'acme.test', actorId: 'me' },
  signOut: async () => 'signed-out' as const,
};
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Fix login',
      status_id: 's1',
      version: 1,
    },
  },
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'bot', kind: 'agent', display_name: 'Triage bot' } },
  { kind: 'actor', record: { id: 'zoe', kind: 'human', display_name: 'Zoe' } },
  {
    kind: 'proposal',
    record: {
      id: 'pr1',
      item_id: 'i1',
      proposer_actor_id: 'bot',
      on_behalf_of_actor_id: 'me',
      mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's1' } },
      rationale_md: 'The fix is merged.',
      status: 'open',
      created_at: minutesAgo(5),
    },
  },
  {
    kind: 'proposal',
    record: {
      id: 'pr2',
      item_id: null,
      proposer_actor_id: 'bot',
      mutation: { name: 'createItem', version: 1, args: { title: 'Add tests' } },
      status: 'open',
      created_at: minutesAgo(10),
    },
  },
  {
    kind: 'proposal',
    record: {
      id: 'pr3',
      item_id: 'i1',
      proposer_actor_id: 'bot',
      mutation: { name: 'assign', version: 1, args: {} },
      status: 'approved',
      created_at: minutesAgo(60),
    },
  },
  {
    kind: 'notification',
    record: {
      id: 'n1',
      reason: 'commented',
      event: {
        type: 'comment.created',
        actor: { id: 'zoe', kind: 'human' },
        subject: { kind: 'comment', id: 'c1' },
        occurred_at: minutesAgo(2),
      },
      item_id: 'i1',
      created_at: minutesAgo(2),
      read_at: null,
    },
  },
  {
    kind: 'notification',
    record: {
      id: 'n2',
      reason: 'proposal_decided',
      event: {
        type: 'proposal.rejected',
        actor: { id: 'zoe', kind: 'human' },
        subject: { kind: 'proposal', id: 'pr9' },
        occurred_at: minutesAgo(90),
      },
      item_id: 'gone',
      created_at: minutesAgo(90),
      read_at: null,
    },
  },
  {
    kind: 'notification',
    record: {
      id: 'n3',
      reason: 'assigned',
      event: {
        type: 'item.updated',
        actor: { id: 'zoe', kind: 'human' },
        subject: { kind: 'item', id: 'i1' },
        occurred_at: minutesAgo(3000),
      },
      item_id: 'i1',
      created_at: minutesAgo(3000),
      read_at: minutesAgo(2000),
    },
  },
];

const open = () =>
  mountApp({ path: '/inbox', records: RECORDS as never[], account: ACCOUNT, actorId: 'me' });
const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('InboxView', () => {
  it('lists open proposals newest first, with who proposed them and why', async () => {
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Inbox');
    expect(document.title).toBe('Inbox · Meadowboard');
    const proposals = wrapper.findAll('.proposal');
    expect(proposals.map((p) => p.get('.change').text())).toEqual([
      'Change the status of Fix login',
      'Create the item “Add tests”',
    ]);
    expect(proposals[0]!.get('.meta').text()).toContain('Proposed by Triage bot for Jana');
    expect(proposals[0]!.get('.rationale').text()).toBe('The fix is merged.');
    expect(proposals[0]!.get('a').attributes('href')).toBe('/projects/WEB/items/i1');
    wrapper.unmount();
  });

  it('approves a proposal, announces it and moves focus to the next one', async () => {
    const { wrapper, engine } = await open();
    const approve = wrapper.findAll('[data-approve]')[0]!;
    expect(approve.text()).toBe('Approve Change the status of Fix login');
    await approve.trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'approveProposal',
      args: { proposal_id: 'pr1' },
    });
    expect(wrapper.findAll('.proposal')).toHaveLength(1);
    await vi.waitFor(() => expect(liveText()).toBe('Approved: Change the status of Fix login.'));
    expect(document.activeElement?.textContent).toContain('Create the item');
    wrapper.unmount();
  });

  it('rejects a proposal', async () => {
    const { wrapper, engine } = await open();
    await wrapper
      .findAll('.proposal')[1]!
      .findAll('button')
      .find((b) => b.text().startsWith('Reject'))!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'rejectProposal',
      args: { proposal_id: 'pr2' },
    });
    wrapper.unmount();
  });

  it('writes each notification from its reason, marks unread ones, and links the item', async () => {
    const { wrapper } = await open();
    const rows = wrapper.findAll('.notification');
    expect(rows.map((r) => r.get('.text').text())).toEqual([
      'Zoe commented on Fix login',
      "Your agent's proposal for an item was rejected",
      'Zoe assigned Fix login to you',
    ]);
    expect(rows.map((r) => r.classes('unread'))).toEqual([true, true, false]);
    expect(rows[0]!.text()).toContain('Unread');
    expect(rows[1]!.find('a').exists()).toBe(false);
    expect(rows[0]!.get('time').text()).toBe('2 minutes ago');
    wrapper.unmount();
  });

  it('marks a notification read when it is opened, and all of them at once', async () => {
    const { wrapper, engine } = await open();
    await wrapper.findAll('.notification')[0]!.get('a').trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'markNotificationsRead',
      args: { notification_ids: ['n1'] },
    });
    wrapper.unmount();

    const second = await open();
    await second.wrapper
      .findAll('main button')
      .find((b) => b.text() === 'Mark all as read')!
      .trigger('click');
    await flush();
    expect(second.engine.pendingMutations[0]).toMatchObject({
      name: 'markNotificationsRead',
      args: { up_to: RECORDS.find((r) => r.record.id === 'n1')!.record.created_at },
    });
    expect(second.wrapper.findAll('.notification.unread')).toHaveLength(0);
    expect(second.wrapper.findAll('main button').some((b) => b.text() === 'Mark all as read')).toBe(
      false,
    );
    second.wrapper.unmount();
  });

  it('explains the empty inbox without a server', async () => {
    const { wrapper } = await mountApp({ path: '/inbox' });
    expect(wrapper.text()).toContain('Nothing is waiting for your review.');
    expect(wrapper.text()).toContain("You're all caught up.");
    expect(wrapper.text()).toContain(
      'The inbox fills in once Meadowboard is connected to a server.',
    );
    wrapper.unmount();
  });
});
