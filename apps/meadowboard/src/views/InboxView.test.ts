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
      created_at: minutesAgo(10),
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
      created_at: minutesAgo(5),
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
  it('lists open proposals oldest first, with who proposed them and why', async () => {
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Inbox');
    expect(document.title).toBe('Inbox · Meadowboard');
    expect(wrapper.get('.waiting').text()).toBe('2 proposals waiting, oldest first');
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

  it('rejects a proposal with the reason the reviewer gives', async () => {
    const { wrapper, engine } = await open();
    await wrapper
      .findAll('.proposal')[1]!
      .findAll('button')
      .find((b) => b.text().startsWith('Reject'))!
      .trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Reject the proposal');
    const field = dialog.get('textarea');
    expect(document.activeElement).toBe(field.element);
    expect(engine.pendingMutations).toHaveLength(0);
    await field.setValue('  We keep this label for bugs.  ');
    await field.trigger('keydown', { key: 'Enter', ctrlKey: true });
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'rejectProposal',
      args: { proposal_id: 'pr2', reason_md: 'We keep this label for bugs.' },
    });
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('X selects proposals, and the batch bar approves them all', async () => {
    const { wrapper, engine } = await open();
    const approve = () => wrapper.findAll('[data-approve]');
    await approve()[0]!.trigger('keydown', { key: 'x' });
    await flush();
    await vi.waitFor(() => expect(liveText()).toBe('1 proposal selected.'));
    const boxes = wrapper.findAll<HTMLInputElement>('.pick input');
    expect(boxes[0]!.element.checked).toBe(true);
    await boxes[1]!.setValue(true);
    const bar = wrapper.get('[role="group"]');
    expect(bar.text()).toContain('2 proposals selected');
    await bar
      .findAll('button')
      .find((b) => b.text() === 'Approve all 2')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args.proposal_id])).toEqual([
      ['approveProposal', 'pr1'],
      ['approveProposal', 'pr2'],
    ]);
    await vi.waitFor(() => expect(liveText()).toBe('Approved 2 proposals.'));
    expect(wrapper.find('[role="group"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('offers to approve proposals of the same kind from the same agent together', async () => {
    const similar = (id: string, minutes: number, item: string) => ({
      kind: 'proposal',
      record: {
        id,
        item_id: item,
        proposer_actor_id: 'bot',
        mutation: { name: 'setStatus', version: 1, args: { item_id: item, status_id: 's1' } },
        status: 'open',
        created_at: minutesAgo(minutes),
      },
    });
    const other = {
      kind: 'proposal',
      record: {
        id: 'pr6',
        item_id: 'i1',
        proposer_actor_id: 'zoe',
        mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's1' } },
        status: 'open',
        created_at: minutesAgo(30),
      },
    };
    const { wrapper, engine } = await mountApp({
      path: '/inbox',
      records: [...RECORDS, similar('pr4', 20, 'i1'), similar('pr5', 25, 'i1'), other] as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const rows = wrapper.findAll('.proposal');
    const similarOf = (id: string) => rows.find((r) => r.attributes('data-proposal') === id)!;
    // The item creation has nothing like it, and Zoe's status change is not the bot's.
    expect(similarOf('pr2').find('.similar').exists()).toBe(false);
    expect(similarOf('pr6').find('.similar').exists()).toBe(false);
    const line = similarOf('pr1').get('.similar');
    expect(line.text()).toContain('2 more like this from Triage bot');
    const button = line.get('button');
    expect(button.text()).toBe('Approve all 3');
    expect(button.attributes('aria-describedby')).toBe(line.get('p').attributes('id'));
    await button.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args.proposal_id])).toEqual([
      ['approveProposal', 'pr1'],
      ['approveProposal', 'pr5'],
      ['approveProposal', 'pr4'],
    ]);
    await vi.waitFor(() => expect(liveText()).toBe('Approved 3 proposals.'));
    wrapper.unmount();
  });

  it('filters the queue by agent and project, kept in the address', async () => {
    const zoes = {
      kind: 'proposal',
      record: {
        id: 'pr7',
        item_id: 'i1',
        proposer_actor_id: 'zoe',
        mutation: { name: 'assign', version: 1, args: { item_id: 'i1' } },
        status: 'open',
        created_at: minutesAgo(3),
      },
    };
    const { wrapper, router } = await mountApp({
      path: '/inbox?agent=zoe',
      records: [...RECORDS, zoes] as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    expect(wrapper.findAll('.proposal').map((p) => p.attributes('data-proposal'))).toEqual(['pr7']);
    expect(wrapper.get('.waiting').text()).toBe('1 of 3 proposals shown');
    const filters = wrapper.get('[role="group"][aria-label="Filter proposals"]');
    expect(filters.text()).toContain('Agent: Zoe');
    // Clear filters shows the whole queue again and leaves the address.
    await filters
      .findAll('button')
      .find((b) => b.text() === 'Clear filters')!
      .trigger('click');
    await flush();
    expect(router.currentRoute.value.query.agent).toBeUndefined();
    expect(wrapper.findAll('.proposal')).toHaveLength(3);
    expect(wrapper.get('.waiting').text()).toBe('3 proposals waiting, oldest first');

    // A project with nothing waiting shows none, and says so.
    await router.replace({ path: '/inbox', query: { project: 'p9' } });
    await flush();
    expect(wrapper.findAll('.proposal')).toHaveLength(0);
    expect(wrapper.text()).toContain('No proposals match these filters.');
    wrapper.unmount();
  });

  it('selects every shown proposal at once, and a filter leaves the hidden ones out', async () => {
    const zoes = {
      kind: 'proposal',
      record: {
        id: 'pr7',
        item_id: 'i1',
        proposer_actor_id: 'zoe',
        mutation: { name: 'assign', version: 1, args: { item_id: 'i1' } },
        status: 'open',
        created_at: minutesAgo(3),
      },
    };
    const { wrapper, router } = await mountApp({
      path: '/inbox',
      records: [...RECORDS, zoes] as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    await wrapper.get('[data-select-all]').trigger('click');
    await flush();
    await vi.waitFor(() => expect(liveText()).toBe('3 proposals selected.'));
    expect(wrapper.findAll<HTMLInputElement>('.pick input').every((b) => b.element.checked)).toBe(
      true,
    );
    // Everything is selected, so the button steps aside.
    expect(wrapper.find('[data-select-all]').exists()).toBe(false);

    // A filter that hides proposals drops them from the selection, so a batch acts only on what is shown.
    await router.replace({ path: '/inbox', query: { agent: 'zoe' } });
    await flush();
    const bar = wrapper.get('[role="group"][aria-label="Decide on the selected proposals"]');
    expect(bar.text()).toContain('1 proposal selected');
    wrapper.unmount();
  });

  it('shows the recent activity of the item a proposal changes, on demand, without a heading', async () => {
    const { wrapper } = await open();
    const [pr1, pr2] = wrapper.findAll('.proposal');
    // A new item has no history yet.
    expect(pr2!.find('details.context').exists()).toBe(false);
    const context = pr1!.get<HTMLDetailsElement>('details.context');
    expect(context.get('summary').text()).toBe('Recent activity on this item');
    expect(context.find('.activity').exists()).toBe(false);
    context.element.open = true;
    await context.trigger('toggle');
    await flush();
    const activity = context.get('.activity');
    expect(activity.element.tagName).toBe('DIV');
    expect(activity.find('h2').exists()).toBe(false);
    wrapper.unmount();
  });

  it('rejects the selected proposals with one reason', async () => {
    const { wrapper, engine } = await open();
    for (const box of wrapper.findAll<HTMLInputElement>('.pick input')) await box.setValue(true);
    await wrapper
      .get('[role="group"]')
      .findAll('button')
      .find((b) => b.text() === 'Reject all 2')!
      .trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('.change').text()).toBe('2 proposals');
    await dialog.get('textarea').setValue('Duplicates.');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { proposal_id: 'pr1', reason_md: 'Duplicates.' },
      { proposal_id: 'pr2', reason_md: 'Duplicates.' },
    ]);
    wrapper.unmount();
  });

  it('Z takes a rejection back: the proposal is reopened and focused again', async () => {
    const { wrapper, engine } = await open();
    await wrapper.findAll('[data-approve]')[1]!.trigger('keydown', { key: 'n' });
    await flush();
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.findAll('.proposal')).toHaveLength(1);
    const heading = wrapper.findAll('h2').find((h) => h.text() === 'Waiting for your review')!;
    await heading.trigger('keydown', { key: 'z' });
    await flush();
    await vi.waitFor(() =>
      expect(engine.pendingMutations.at(-1)).toMatchObject({
        name: 'reopenProposal',
        args: { proposal_id: 'pr2' },
      }),
    );
    await vi.waitFor(() => expect(wrapper.findAll('.proposal')).toHaveLength(2));
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        wrapper.get('[data-proposal="pr2"] [data-approve]').element,
      ),
    );
    wrapper.unmount();
  });

  it('Cancel in the reject dialog keeps the proposal', async () => {
    const { wrapper, engine } = await open();
    await wrapper.findAll('[data-approve]')[0]!.trigger('keydown', { key: 'n' });
    await flush();
    await wrapper
      .findAll('dialog[open] button')
      .find((b) => b.text() === 'Cancel')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations).toHaveLength(0);
    expect(wrapper.findAll('.proposal')).toHaveLength(2);
    wrapper.unmount();
  });

  it('moves with J and K, approves with Y, rejects with N and opens the item with O', async () => {
    const { wrapper, engine, router } = await open();
    const buttons = () => wrapper.findAll('[data-approve]');
    expect(buttons()[0]!.attributes('aria-keyshortcuts')).toBe('Y');
    (buttons()[0]!.element as HTMLElement).focus();
    await buttons()[0]!.trigger('keydown', { key: 'j' });
    expect(document.activeElement).toBe(buttons()[1]!.element);
    await buttons()[1]!.trigger('keydown', { key: 'k' });
    expect(document.activeElement).toBe(buttons()[0]!.element);

    await buttons()[1]!.trigger('keydown', { key: 'n' });
    await flush();
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'rejectProposal',
      args: { proposal_id: 'pr2' },
    });
    expect(engine.pendingMutations[0]!.args).not.toHaveProperty('reason_md');
    expect(wrapper.findAll('.proposal')).toHaveLength(1);

    await buttons()[0]!.trigger('keydown', { key: 'o' });
    await flush();
    await vi.waitUntil(() => router.currentRoute.value.fullPath === '/projects/WEB/items/i1');
    wrapper.unmount();

    const again = await open();
    await again.wrapper.findAll('[data-approve]')[0]!.trigger('keydown', { key: 'y' });
    await flush();
    expect(again.engine.pendingMutations[0]).toMatchObject({
      name: 'approveProposal',
      args: { proposal_id: 'pr1' },
    });
    again.wrapper.unmount();
  });

  it('E edits a proposed title before approving it', async () => {
    const { wrapper, engine } = await open();
    const proposal = wrapper.findAll('.proposal').find((p) => p.text().includes('Add tests'))!;
    const edit = proposal.findAll('button').find((b) => b.text().startsWith('Edit and approve'))!;
    expect(edit.attributes('aria-keyshortcuts')).toBe('E');
    await proposal.get('[data-approve]').trigger('keydown', { key: 'e' });
    await flush();
    const dialog = wrapper.get('dialog[open]');
    const field = dialog.get('input');
    expect((field.element as HTMLInputElement).value).toBe('Add tests');
    await field.setValue('  ');
    await dialog.get('form').trigger('submit');
    expect(dialog.text()).toContain('Enter a title.');
    expect(engine.pendingMutations).toHaveLength(0);
    await field.setValue('Add unit tests');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'approveProposal',
      args: { proposal_id: 'pr2', args: { title: 'Add unit tests' } },
    });
    // A proposal with nothing to edit offers no Edit and approve.
    expect(
      wrapper.findAll('button').filter((b) => b.text().startsWith('Edit and approve')),
    ).toHaveLength(
      wrapper.findAll('.proposal').filter((p) => p.text().includes('Fix login')).length,
    );
    wrapper.unmount();
  });

  it('writes each notification from its reason, marks unread ones, and links the item', async () => {
    const { wrapper } = await open();
    const rows = wrapper.findAll('.notification');
    // The two notifications about Fix login collapse into the newer one.
    expect(rows.map((r) => r.get('.text').text())).toEqual([
      'Zoe commented on Fix login',
      "Your agent's proposal for an item was rejected",
    ]);
    expect(rows[0]!.get('.earlier').text()).toBe('1 earlier update');
    expect(rows[1]!.find('.earlier').exists()).toBe(false);
    expect(rows.map((r) => r.classes('unread'))).toEqual([true, true]);
    expect(rows[0]!.text()).toContain('Unread');
    expect(rows[1]!.find('a').exists()).toBe(false);
    expect(rows[0]!.get('time').text()).toBe('2 minutes ago');
    wrapper.unmount();
  });

  it('writes replies and project updates, and links a project update to its project', async () => {
    const note = (
      id: string,
      reason: string,
      event: Record<string, unknown>,
      item_id: string | null,
    ) => ({
      kind: 'notification',
      record: {
        id,
        reason,
        event: { actor: { id: 'zoe', kind: 'human' }, occurred_at: minutesAgo(1), ...event },
        item_id,
        created_at: minutesAgo(1),
        read_at: null,
      },
    });
    const { wrapper } = await mountApp({
      path: '/inbox',
      records: [
        ...RECORDS.filter((r) => r.kind !== 'notification'),
        note(
          'n7',
          'replied',
          { type: 'comment.created', subject: { kind: 'comment', id: 'c7' } },
          'i1',
        ),
        note(
          'n8',
          'project_update_posted',
          {
            type: 'project_update.posted',
            subject: { kind: 'project_update', id: 'u1' },
            payload: { update: { id: 'u1', project_id: 'p1', health: 'at_risk' } },
          },
          null,
        ),
      ] as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const rows = wrapper.findAll('.notification');
    expect(rows.map((r) => r.get('.text').text()).toSorted()).toEqual([
      'Zoe posted an update on Website',
      'Zoe replied to your comment on Fix login',
    ]);
    const update = rows.find((r) => r.text().includes('posted an update'))!;
    expect(update.get('a').attributes('href')).toBe('/projects/WEB');
    wrapper.unmount();
  });

  it('writes due-date reminders with a calendar instead of an avatar', async () => {
    const reminder = (id: string, reason: string, type: string) => ({
      kind: 'notification',
      record: {
        id,
        reason,
        event: {
          actor: { id: 'zoe', kind: 'human' },
          occurred_at: minutesAgo(1),
          type,
          subject: { kind: 'item', id: 'i1' },
          payload: { due_on: '2026-03-10' },
        },
        item_id: 'i1',
        created_at: minutesAgo(1),
        read_at: null,
      },
    });
    const { wrapper } = await mountApp({
      path: '/inbox',
      records: [
        ...RECORDS.filter((r) => r.kind !== 'notification'),
        reminder('n9', 'due_soon', 'item.due_soon'),
      ] as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const row = wrapper.get('.notification');
    expect(row.get('.text').text()).toBe('Fix login is due tomorrow');
    expect(row.find('.reminder').exists()).toBe(true);
    expect(row.find('.avatar').exists()).toBe(false);
    expect(row.get('a').attributes('href')).toContain('/items/');
    wrapper.unmount();
  });
  it('marks every unread notification about an item read from its row', async () => {
    // Ids of their own: a notification is only ever marked read once per page load.
    const records = RECORDS.map((r) =>
      r.record.id === 'n1' || r.record.id === 'n3'
        ? { ...r, record: { ...r.record, id: `g${r.record.id}`, read_at: null } }
        : r,
    );
    const { wrapper, engine } = await mountApp({
      path: '/inbox',
      records: records as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const row = wrapper.findAll('.notification')[0]!;
    await row.get('button.mark').trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'markNotificationsRead',
      args: { notification_ids: ['gn1', 'gn3'] },
    });
    wrapper.unmount();
  });

  it('U marks a row read, then unread again, and a read row offers Mark as unread', async () => {
    // Ids of their own: a notification is only ever marked read once per page load.
    const records = RECORDS.map((r) =>
      r.kind === 'notification' ? { ...r, record: { ...r.record, id: `u${r.record.id}` } } : r,
    );
    const { wrapper, engine } = await mountApp({
      path: '/inbox',
      records: records as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    const row = () => wrapper.findAll('.notification')[1]!;
    const id = engine.pendingMutations.length;
    await row().get('.text').trigger('keydown', { key: 'u' });
    await flush();
    expect(engine.pendingMutations[id]).toMatchObject({ name: 'markNotificationsRead' });
    expect(row().classes('unread')).toBe(false);
    await vi.waitFor(() => expect(liveText()).toBe('Marked as read.'));

    const button = row().get('button.mark');
    expect(button.attributes('aria-label') ?? button.text()).toContain('Mark as unread');
    expect(button.attributes('aria-keyshortcuts')).toBe('U');
    await row().get('.text').trigger('keydown', { key: 'u' });
    await flush();
    const ids = engine.pendingMutations[id]!.args.notification_ids as string[];
    expect(engine.pendingMutations[id + 1]).toMatchObject({
      name: 'markNotificationsUnread',
      args: { notification_ids: [ids.at(-1)] },
    });
    expect(row().classes('unread')).toBe(true);
    await vi.waitFor(() => expect(liveText()).toBe('Marked as unread.'));

    // Read again from the button: the earlier mark doesn't block it.
    await row().get('button.mark').trigger('click');
    await flush();
    expect(engine.pendingMutations[id + 2]).toMatchObject({ name: 'markNotificationsRead' });
    wrapper.unmount();
  });

  it('E archives a row with all its notifications, and Undo brings it back', async () => {
    const { wrapper, engine } = await open();
    const texts = () => wrapper.findAll('.notification .text').map((r) => r.text());
    expect(texts()).toEqual([
      'Zoe commented on Fix login',
      "Your agent's proposal for an item was rejected",
    ]);
    const first = wrapper.findAll('.notification')[0]!;
    expect(first.get('button.archive').attributes('aria-keyshortcuts')).toBe('E');
    await first.get('.text').trigger('keydown', { key: 'e' });
    await flush();
    const archived = engine.pendingMutations.at(-1)!;
    expect(archived.name).toBe('archiveNotifications');
    expect([...(archived.args.notification_ids as string[])].sort()).toEqual(['n1', 'n3']);
    expect(texts()).toEqual(["Your agent's proposal for an item was rejected"]);
    await vi.waitFor(() => expect(liveText()).toBe('Archived the notification.'));

    // The newest toast's Undo: earlier tests may have left toasts of their own.
    [...document.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim().startsWith('Undo'))
      .at(-1)!
      .click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ name: 'unarchiveNotifications' });
    expect(texts()).toHaveLength(2);

    await wrapper.findAll('.notification')[1]!.get('button.archive').trigger('click');
    await flush();
    expect(texts()).toEqual(['Zoe commented on Fix login']);
    wrapper.unmount();
  });

  it('H opens the snooze menu; a choice snoozes the row, and Undo brings it back', async () => {
    const { wrapper, engine } = await open();
    const texts = () => wrapper.findAll('.notification .text').map((r) => r.text());
    const first = wrapper.findAll('.notification')[0]!;
    expect(first.get('.snooze button').attributes('aria-keyshortcuts')).toBe('H');
    await first.get('.text').trigger('keydown', { key: 'h' });
    await flush();
    const choices = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(choices.map((c) => c.textContent?.trim())).toEqual([
      'In 3 hours',
      'Tomorrow morning',
      'Next week',
    ]);
    expect(document.activeElement).toBe(choices[0]);
    choices[1]!.click();
    await flush();
    const snoozed = engine.pendingMutations.at(-1)!;
    expect(snoozed.name).toBe('snoozeNotifications');
    expect([...(snoozed.args.notification_ids as string[])].sort()).toEqual(['n1', 'n3']);
    const until = new Date(String(snoozed.args.until));
    expect(until.getHours()).toBe(9);
    expect(until.getTime()).toBeGreaterThan(Date.now());
    expect(texts()).toEqual(["Your agent's proposal for an item was rejected"]);
    await vi.waitFor(() => expect(liveText()).toMatch(/^Snoozed until .+\.$/));

    [...document.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim().startsWith('Undo'))
      .at(-1)!
      .click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ name: 'unsnoozeNotifications' });
    expect(texts()).toHaveLength(2);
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

  it('Shift+U marks every notification read, and Undo marks those unread again', async () => {
    const { wrapper, engine } = await open();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'U', shiftKey: true, bubbles: true, cancelable: true }),
    );
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ name: 'markNotificationsRead' });
    expect(wrapper.findAll('.notification.unread')).toHaveLength(0);
    await vi.waitFor(() => expect(liveText()).toBe('Marked all notifications as read.'));

    [...document.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim().startsWith('Undo'))
      .at(-1)!
      .click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'markNotificationsUnread',
      args: { notification_ids: ['n1', 'n2'] },
    });
    expect(wrapper.findAll('.notification.unread')).toHaveLength(2);
    wrapper.unmount();
  });

  it('J and K move between notification rows, to a row without a link too', async () => {
    const { wrapper } = await open();
    const rows = wrapper.findAll('.notification');
    const first = rows[0]!.get('a.text').element as HTMLElement;
    const key = async (key: string) => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await flush();
    };
    first.focus();
    await key('j');
    expect(rows[1]!.element.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toBe('BUTTON');
    await key('j');
    expect(rows[1]!.element.contains(document.activeElement)).toBe(true);
    await key('k');
    expect(document.activeElement).toBe(first);
    await key('ArrowDown');
    expect(rows[1]!.element.contains(document.activeElement)).toBe(true);
    wrapper.unmount();
  });

  it('Unread only hides read notifications, keeps it in the address, and moves focus on', async () => {
    const { wrapper, router } = await open();
    const toggle = () => wrapper.findAll('main button').find((b) => b.text() === 'Unread only')!;
    expect(toggle().attributes('aria-pressed')).toBe('false');
    expect(wrapper.findAll('.notification')).toHaveLength(2);

    await toggle().trigger('click');
    await flush();
    expect(toggle().attributes('aria-pressed')).toBe('true');
    expect(router.currentRoute.value.query.show).toBe('unread');
    await vi.waitFor(() => expect(liveText()).toBe('Showing 2 unread notifications.'));
    // The row for Fix login stands for one unread and one read notification, so it stays.
    expect(wrapper.findAll('.notification')).toHaveLength(2);

    // Marking the first row read takes it out of the list; focus goes to the next row.
    await wrapper.findAll('.notification')[0]!.get('button.mark').trigger('click');
    await flush();
    expect(wrapper.findAll('.notification')).toHaveLength(1);
    expect(document.activeElement?.id).toMatch(/-notifications$/);

    await wrapper.findAll('.notification')[0]!.get('button.mark').trigger('click');
    await flush();
    expect(wrapper.text()).toContain('No unread notifications.');

    await toggle().trigger('click');
    await flush();
    expect(router.currentRoute.value.query.show).toBeUndefined();
    await vi.waitFor(() => expect(liveText()).toBe('Showing all notifications.'));
    expect(wrapper.findAll('.notification')).toHaveLength(2);
    wrapper.unmount();
  });

  it('says the inbox needs a server, instead of claiming nothing is waiting', async () => {
    const { wrapper } = await mountApp({ path: '/inbox' });
    expect(wrapper.text()).toContain(
      'The inbox is kept on the server. Sign in to a workspace to see it.',
    );
    expect(wrapper.text()).not.toContain('Nothing is waiting for your review.');
    expect(wrapper.text()).not.toContain("You're all caught up.");
    expect(wrapper.text()).not.toContain('Waiting for your review');
    wrapper.unmount();
  });
});

describe('InboxView change sets', () => {
  // Each a minute older than the one before, so the inbox (newest first) lists them in this order.
  const changeSetNotification = (
    id: string,
    reason: string,
    type: string,
    setId: string,
    minutes: number,
  ) => ({
    kind: 'notification',
    record: {
      id,
      reason,
      event: {
        type,
        actor: { id: 'zoe', kind: 'human' },
        subject: { kind: 'change_set', id: setId },
        occurred_at: minutesAgo(minutes),
      },
      item_id: null,
      created_at: minutesAgo(minutes),
      read_at: null,
    },
  });
  const records = [
    { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Jana' } },
    { kind: 'actor', record: { id: 'zoe', kind: 'human', display_name: 'Zoe' } },
    changeSetNotification('n1', 'change_set_waiting', 'change_set.created', 'cs1', 1),
    changeSetNotification('n2', 'change_set_decided', 'change_set.applied', 'cs2', 2),
    changeSetNotification('n3', 'change_set_decided', 'change_set.discarded', 'cs3', 3),
  ];

  it('names each change set, links it, and marks it read when opened', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const title = { '/v1/change-sets/cs1': 'Support desk', '/v1/change-sets/cs2': 'Labels' }[
          String(input)
        ];
        return title
          ? new Response(JSON.stringify({ id: String(input).split('/').pop(), title }), {
              headers: { 'content-type': 'application/json' },
            })
          : new Response(null, { status: 404 });
      }),
    );
    const { wrapper, engine, router } = await mountApp({
      path: '/inbox',
      records: records as never[],
      account: ACCOUNT,
      actorId: 'me',
    });
    await vi.waitFor(() =>
      expect(wrapper.findAll('.notification .text').map((r) => r.text())).toEqual([
        'Zoe drafted the change set “Support desk” for your review',
        'Zoe applied your change set “Labels”',
        'Zoe discarded your change set',
      ]),
    );
    const link = wrapper.get('.notification a');
    expect(link.attributes('href')).toBe('/changes/cs1');
    await router.push('/changes/cs3');
    await flush();
    expect(engine.pendingMutations).toContainEqual(
      expect.objectContaining({
        name: 'markNotificationsRead',
        args: { notification_ids: ['n3'] },
      }),
    );
    wrapper.unmount();
    vi.unstubAllGlobals();
  });
});
