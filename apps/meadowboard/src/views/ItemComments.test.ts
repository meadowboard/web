import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Bot' } },
  {
    kind: 'comment',
    record: {
      id: 'c1',
      item_id: 'i1',
      author_actor_id: 'a2',
      body_md: 'From the bot',
      edited_at: '2026-11-30T09:30:00Z',
      created_at: '2026-11-30T09:00:00Z',
    },
  },
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', number: 7, title: 'Write copy', rank: 'a', version: 4 },
  },
];

async function withOwnComment() {
  const mounted = await mountApp({ path: '/projects/WEB/items/i1', records });
  await mounted.wrapper.get('.new textarea').setValue('Mine');
  await mounted.wrapper.get('.new').trigger('submit');
  await flush();
  return mounted;
}

const articles = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('.comment');

describe('Comment editing', () => {
  it("marks edited comments and offers no edit or delete on someone else's", async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    const [theirs] = articles(wrapper);
    expect(theirs!.get('header').text()).toContain('Edited');
    // Anyone may reply to a thread or resolve it; only the author edits or deletes.
    expect(theirs!.findAll('button').map((b) => b.text())).toEqual(['Reply', 'Resolve thread']);
    wrapper.unmount();
  });

  it('edits your own comment, and Cancel leaves it unchanged', async () => {
    const { wrapper, engine } = await withOwnComment();
    const mine = () => articles(wrapper)[1]!;
    const edit = mine()
      .findAll('button')
      .find((b) => b.text() === 'Edit')!;
    expect(edit.attributes('aria-describedby')).toBe(mine().get('header').attributes('id'));

    await edit.trigger('click');
    await flush();
    const field = mine().get('textarea');
    expect(document.activeElement).toBe(field.element);
    expect((field.element as HTMLTextAreaElement).value).toBe('Mine');
    await field.setValue('Changed my mind');
    await mine()
      .findAll('button')
      .find((b) => b.text() === 'Cancel')!
      .trigger('click');
    await flush();
    expect(mine().get('.body').text()).toBe('Mine');
    expect(document.activeElement?.textContent?.trim()).toBe('Edit');

    await mine()
      .findAll('button')
      .find((b) => b.text() === 'Edit')!
      .trigger('click');
    await flush();
    await mine().get('textarea').setValue('Mine, revised');
    await mine().get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'editComment',
      args: { body_md: 'Mine, revised' },
    });
    expect(mine().get('.body').text()).toBe('Mine, revised');
    expect(mine().get('header').text()).toContain('Edited');
    expect(document.activeElement?.textContent?.trim()).toBe('Edit');
    wrapper.unmount();
  });

  it('refuses an empty edit and sends nothing for an unchanged one', async () => {
    const { wrapper, engine } = await withOwnComment();
    const mine = () => articles(wrapper)[1]!;
    await mine()
      .findAll('button')
      .find((b) => b.text() === 'Edit')!
      .trigger('click');
    await flush();
    await mine().get('textarea').setValue('  ');
    await mine().get('form').trigger('submit');
    await flush();
    expect(mine().get('textarea').attributes('aria-invalid')).toBe('true');
    expect(mine().text()).toContain('Write a comment first.');
    await mine().get('textarea').setValue('Mine');
    await mine().get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => m.name)).toEqual(['addComment']);
    wrapper.unmount();
  });

  it('deletes your own comment after confirming', async () => {
    const { wrapper, engine } = await withOwnComment();
    await articles(wrapper)[1]!
      .findAll('button')
      .find((b) => b.text() === 'Delete')!
      .trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Delete this comment?');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Delete comment')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({ name: 'deleteComment' });
    expect(articles(wrapper)).toHaveLength(1);
    expect(document.activeElement).toBe(wrapper.get('.new textarea').element);
    wrapper.unmount();
  });

  it('moves focus to the new comment field on M', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    await flush();
    const field = wrapper.get('.new textarea').element;
    expect(document.activeElement).toBe(field);
    const typed = new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true });
    field.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
    wrapper.unmount();
  });

  it('sends the comment with Ctrl+Enter and says so beside the button', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/items/i1', records });
    const field = wrapper.get('.new textarea');
    expect(field.attributes('aria-keyshortcuts')).toBe('Control+Enter Meta+Enter');
    const hint = wrapper.get(`#${field.attributes('aria-describedby')}`);
    expect(hint.text()).toBe('Ctrl+Enter to send');
    await field.setValue('Quick note');
    await field.trigger('keydown', { key: 'Enter', ctrlKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args.body_md])).toEqual([
      ['addComment', 'Quick note'],
    ]);
    expect((field.element as HTMLTextAreaElement).value).toBe('');
    wrapper.unmount();
  });

  it('starts as one line and grows with the comment', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    const field = wrapper.get('.new textarea');
    expect(field.attributes('rows')).toBe('1');
    const element = field.element as HTMLTextAreaElement;
    Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => 120 });
    await field.setValue('One\nTwo\nThree\nFour');
    await flush();
    expect(element.style.blockSize).toMatch(/^\d+px$/);
    wrapper.unmount();
  });

  it('keeps an unsent comment per item on this device, and forgets it once sent', async () => {
    const twoItems = [
      ...records,
      {
        kind: 'item',
        record: {
          id: 'i2',
          project_id: 'p1',
          number: 8,
          title: 'Pick font',
          rank: 'b',
          version: 1,
        },
      },
    ];
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: twoItems,
    });
    const field = () => wrapper.get('.new textarea');
    await field().setValue('Half a thought');
    await router.push('/projects/WEB/items/i2');
    await flush();
    expect((field().element as HTMLTextAreaElement).value).toBe('');
    await router.push('/projects/WEB/items/i1');
    await flush();
    expect((field().element as HTMLTextAreaElement).value).toBe('Half a thought');
    // Kept on the device, so a new page load finds it too.
    expect(JSON.parse(localStorage.getItem('meadowboard.commentDrafts')!)).toEqual({
      i1: 'Half a thought',
    });
    await wrapper.get('.new').trigger('submit');
    await flush();
    expect(localStorage.getItem('meadowboard.commentDrafts')).toBeNull();
    wrapper.unmount();
  });
});

describe('Comment reactions', () => {
  const withReactions = records.map((r) =>
    r.kind === 'comment'
      ? {
          ...r,
          record: {
            ...r.record,
            reactions: [
              { emoji: '👍', actor_ids: ['a2', 'me'] },
              { emoji: '🎉', actor_ids: ['a2'] },
            ],
          },
        }
      : r,
  );
  const reactionButtons = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
    articles(wrapper)[0]!.findAll('.reactions button.reaction');

  it('shows reactions with counts, and toggles your own', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: withReactions,
      actorId: 'me',
    });
    const group = articles(wrapper)[0]!.get('.reactions');
    expect(group.attributes('role')).toBe('group');
    expect(group.attributes('aria-label')).toBe('Reactions');
    expect(
      reactionButtons(wrapper).map((b) => [
        b.text().replace(/\s+/g, ' '),
        b.attributes('aria-label'),
        b.attributes('aria-pressed'),
      ]),
    ).toEqual([
      ['👍 2', '👍 2 reactions', 'true'],
      ['🎉 1', '🎉 1 reaction', 'false'],
    ]);
    await reactionButtons(wrapper)[0]!.trigger('click');
    await flush();
    await reactionButtons(wrapper)[1]!.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['removeReaction', { comment_id: 'c1', emoji: '👍' }],
      ['addReaction', { comment_id: 'c1', emoji: '🎉' }],
    ]);
    expect(reactionButtons(wrapper).map((b) => b.text().replace(/\s+/g, ' '))).toEqual([
      '👍 1',
      '🎉 2',
    ]);
    expect(reactionButtons(wrapper).map((b) => b.attributes('aria-pressed'))).toEqual([
      'false',
      'true',
    ]);
    wrapper.unmount();
  });

  it('adds a reaction from the menu', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records,
      actorId: 'me',
    });
    const menu = articles(wrapper)[0]!.get('.add-reaction');
    expect(menu.get('button').text()).toBe('Add a reaction');
    await menu.get('button').trigger('click');
    await flush();
    const items = menu.findAll('[role="menuitemcheckbox"]');
    expect(items.map((i) => i.text())).toEqual([
      '👍 Thumbs up',
      '👎 Thumbs down',
      '😄 Laugh',
      '🎉 Hooray',
      '😕 Confused',
      '❤️ Heart',
      '🚀 Rocket',
      '👀 Eyes',
    ]);
    await items[6]!.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['addReaction', { comment_id: 'c1', emoji: '🚀' }],
    ]);
    expect(reactionButtons(wrapper).map((b) => b.text().replace(/\s+/g, ' '))).toEqual(['🚀 1']);
    wrapper.unmount();
  });

  it('shows reactions without changes when signed out or read-only', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records: withReactions });
    expect(reactionButtons(wrapper).map((b) => b.attributes('disabled'))).toEqual(['', '']);
    expect(articles(wrapper)[0]!.find('.add-reaction').exists()).toBe(false);
    wrapper.unmount();
  });
});

describe('Comment threads', () => {
  const thread = (resolved: boolean) => [
    ...records.map((r) =>
      r.kind === 'comment' && resolved
        ? {
            ...r,
            record: {
              ...r.record,
              resolved_at: '2026-11-30T10:00:00Z',
              resolved_by_actor_id: 'a2',
            },
          }
        : r,
    ),
    {
      kind: 'comment',
      record: {
        id: 'c2',
        item_id: 'i1',
        author_actor_id: 'a2',
        parent_comment_id: 'c1',
        body_md: 'A reply',
        created_at: '2026-11-30T09:10:00Z',
      },
    },
    {
      kind: 'comment',
      record: {
        id: 'c3',
        item_id: 'i1',
        author_actor_id: 'a2',
        body_md: 'Later, on its own',
        created_at: '2026-11-30T09:05:00Z',
      },
    },
  ];
  const bodies = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
    wrapper
      .findAll('.list > li')
      .map((li) => [li.classes('reply'), li.find('.body').exists() ? li.get('.body').text() : '']);
  const button = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper'], name: string) =>
    wrapper.findAll('.list button').find((b) => b.text() === name)!;

  it('puts replies under the comment they answer and sends a reply', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: thread(false),
    });
    expect(bodies(wrapper)).toEqual([
      [false, 'From the bot'],
      [true, 'A reply'],
      [false, 'Later, on its own'],
    ]);
    expect(wrapper.findAll('.list > li')[1]!.get('header').text()).toContain('Reply to Bot:');
    // A reply offers no Reply of its own: replies are one level deep.
    expect(
      wrapper
        .findAll('.list > li')[1]!
        .findAll('button')
        .map((b) => b.text()),
    ).toEqual([]);
    await button(wrapper, 'Reply').trigger('click');
    await flush();
    const field = wrapper.get('.reply-form textarea');
    expect(document.activeElement).toBe(field.element);
    expect(wrapper.get(`label[for="${field.attributes('id')}"]`).text()).toBe('Reply to Bot');
    // The field sits under the thread's last reply.
    expect(wrapper.findAll('.list > li')[1]!.find('.reply-form').exists()).toBe(true);
    await wrapper.get('.reply-form').trigger('submit');
    await flush();
    expect(field.attributes('aria-invalid')).toBe('true');
    await field.setValue('Thanks');
    await wrapper.get('.reply-form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      [
        'addComment',
        {
          comment_id: expect.any(String),
          item_id: 'i1',
          parent_comment_id: 'c1',
          body_md: 'Thanks',
        },
      ],
    ]);
    expect(bodies(wrapper).map(([, body]) => body)).toEqual([
      'From the bot',
      'A reply',
      'Thanks',
      'Later, on its own',
    ]);
    expect(wrapper.find('.reply-form').exists()).toBe(false);
    expect((document.activeElement as HTMLElement).textContent?.trim()).toBe('Reply');
    wrapper.unmount();
  });

  it('resolves a thread, which folds it away, and opens it again', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: thread(false),
      actorId: 'me',
    });
    await button(wrapper, 'Resolve thread').trigger('click');
    await flush();
    expect(bodies(wrapper)).toEqual([
      [false, ''],
      [false, 'Later, on its own'],
    ]);
    const first = wrapper.findAll('.list > li')[0]!;
    expect(first.get('.resolved').text()).toContain('Resolved by You');
    const show = first.get('[data-action="show"]');
    expect(show.text()).toBe('Show thread and 1 reply');
    expect(show.attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(show.element);
    await show.trigger('click');
    await flush();
    expect(show.attributes('aria-expanded')).toBe('true');
    expect(show.text()).toBe('Hide thread');
    expect(bodies(wrapper).map(([, body]) => body)).toEqual([
      'From the bot',
      'A reply',
      'Later, on its own',
    ]);
    await button(wrapper, 'Reopen thread').trigger('click');
    await flush();
    expect(wrapper.find('.resolved').exists()).toBe(false);
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['resolveComment', { comment_id: 'c1' }],
      ['unresolveComment', { comment_id: 'c1' }],
    ]);
    wrapper.unmount();
  });

  it('shows a resolved thread folded, with who resolved it', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records: thread(true) });
    expect(wrapper.get('.resolved').text()).toContain('Resolved by Bot');
    expect(bodies(wrapper).map(([, body]) => body)).toEqual(['', 'Later, on its own']);
    wrapper.unmount();
  });
});
