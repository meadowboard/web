import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  {
    kind: 'status',
    record: { id: 's2', project_id: 'p1', name_key: 'status.done', category: 'done', position: 1 },
  },
  ...(
    [
      ['i1', 1, 'Write copy', 'a1'],
      ['i2', 2, 'Pick font', 'a0'],
      ['i3', 3, 'Buy domain', 'a2'],
    ] as const
  ).map(([id, number, title, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id: 's1', rank, priority: 0, version: 5 },
  })),
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Ada' } },
];

const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const undo = () =>
  [...document.querySelectorAll('button')]
    .filter((b) => b.textContent?.trim().startsWith('Undo'))
    .at(-1)!;

async function open() {
  const mounted = await mountApp({
    path: '/projects/WEB/board',
    records,
    account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'x' } as never,
  });
  const title = (id: string) =>
    mounted.wrapper.get(`[data-item-id="${id}"] .card-title a`).element as HTMLElement;
  const press = async (id: string, key: string) => {
    title(id).focus();
    title(id).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await flush();
  };
  return { ...mounted, title, press };
}

describe('BoardView card keys', () => {
  it('X selects cards, and the bulk bar sets the priority of every selected card', async () => {
    const { wrapper, engine, press } = await open();
    await press('i1', 'x');
    await press('i3', 'x');
    expect(wrapper.find('[data-item-id="i1"]').classes()).toContain('selected');
    const bar = wrapper.get('[role="toolbar"]');
    expect(bar.text()).toContain('2 selected');
    await press('i3', 'p');
    await flush();
    const field = document.activeElement as HTMLInputElement;
    expect(field.getAttribute('role')).toBe('combobox');
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes('High'),
    )!;
    option.click();
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args.item_id])).toEqual([
      ['updateItemFields', 'i1'],
      ['updateItemFields', 'i3'],
    ]);
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('A with nothing selected opens the assignee picker for the focused card alone', async () => {
    const { wrapper, engine, press } = await open();
    await press('i2', 'a');
    await flush();
    expect(wrapper.get('[role="toolbar"]').text()).toContain('1 selected');
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes('Ada'),
    )!;
    option.click();
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i2', assignee_actor_id: 'me' }],
    ]);
    wrapper.unmount();
  });

  it('Escape clears the selection and keeps focus on the card', async () => {
    const { wrapper, press, title } = await open();
    await press('i2', 'x');
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(true);
    await press('i2', 'Escape');
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(false);
    expect(document.activeElement).toBe(title('i2'));
    wrapper.unmount();
  });

  it('I assigns the focused card to the person signed in, with Undo', async () => {
    const { wrapper, engine, press } = await open();
    await press('i2', 'i');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i2', assignee_actor_id: 'me' }],
    ]);
    await vi.waitFor(() => expect(live()).toBe('Assigned 1 item to Ada.'));
    undo().click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'assign',
      args: { item_id: 'i2', assignee_actor_id: null },
    });
    wrapper.unmount();
  });

  it('Backspace archives the focused card, moves focus on, and Undo restores it', async () => {
    const { wrapper, engine, press, title } = await open();
    // The column: Pick font (i2), Write copy (i1), Buy domain (i3).
    await press('i1', 'Backspace');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['archiveItem', { item_id: 'i1' }],
    ]);
    expect(wrapper.find('[data-item-id="i1"]').exists()).toBe(false);
    expect(document.activeElement).toBe(title('i3'));
    await vi.waitFor(() => expect(live()).toBe('Archived 1 item.'));
    undo().click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'unarchiveItem',
      args: { item_id: 'i1' },
    });
    expect(wrapper.find('[data-item-id="i1"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it("S opens the card's Move menu on the first other status, and Enter moves it there", async () => {
    const { wrapper, engine, press } = await open();
    await press('i3', 's');
    await flush();
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    expect(document.activeElement?.textContent?.trim()).toBe('To Done');
    (document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setStatus',
      args: { item_id: 'i3', status_id: 's2' },
    });
    wrapper.unmount();
  });

  it('E opens the rename dialog for the focused card', async () => {
    const { wrapper, engine, press } = await open();
    await press('i3', 'e');
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Rename WEB-3');
    const field = dialog.get('input');
    expect((field.element as HTMLInputElement).value).toBe('Buy domain');
    await field.setValue('Buy the domain');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'updateItemFields',
      args: { item_id: 'i3', fields: { title: 'Buy the domain' } },
    });
    wrapper.unmount();
  });

  it('D opens the due date dialog for the focused card', async () => {
    const { wrapper, press } = await open();
    await press('i2', 'd');
    expect(wrapper.get('dialog[open] h2').text()).toContain('WEB-2');
    wrapper.unmount();
  });

  it('Ctrl+C copies the card reference, and Ctrl+Shift+C its link', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { wrapper } = await open();
    const link = wrapper.get('[data-item-id="i2"] .card-title a').element as HTMLElement;
    const key = async (init: KeyboardEventInit) => {
      link.focus();
      link.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
      );
      await flush();
    };

    await key({ key: 'c', ctrlKey: true });
    expect(writeText).toHaveBeenLastCalledWith('WEB-2');
    await vi.waitFor(() => expect(live()).toBe('Copied WEB-2.'));

    await key({ key: 'C', ctrlKey: true, shiftKey: true });
    expect(writeText).toHaveBeenLastCalledWith(
      new URL(link.getAttribute('href')!, location.href).href,
    );
    await vi.waitFor(() => expect(live()).toBe('Link copied.'));

    // Selected text is copied as usual.
    const selection = window.getSelection()!;
    selection.selectAllChildren(link);
    await key({ key: 'c', ctrlKey: true });
    expect(writeText).toHaveBeenCalledTimes(2);
    selection.removeAllRanges();

    wrapper.unmount();
    Reflect.deleteProperty(navigator, 'clipboard');
  });
});
