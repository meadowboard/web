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
  it("marks edited comments and offers no actions on someone else's", async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    const [theirs] = articles(wrapper);
    expect(theirs!.get('header').text()).toContain('Edited');
    expect(theirs!.findAll('button')).toEqual([]);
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
});
