import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  ...(
    [
      ['i1', 1, 'Write copy'],
      ['i2', 2, 'Pick font'],
      ['i3', 3, 'Buy domain'],
    ] as const
  ).map(([id, number, title]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id: 's1', priority: 0, version: 5 },
  })),
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Ada' } },
];

const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

async function open() {
  const mounted = await mountApp({
    path: '/projects/WEB/table',
    records,
    account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'x' } as never,
  });
  const titles = () =>
    mounted.wrapper.findAll('tbody th.col-title a').map((a) => a.element as HTMLElement);
  const press = async (key: string) => {
    (document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
    await flush();
  };
  return { ...mounted, titles, press };
}

describe('TableView row keys', () => {
  it('X selects rows, and P sets the priority of every selected row from the bulk bar', async () => {
    const { wrapper, engine, titles, press } = await open();
    const [first, , third] = titles();
    first!.focus();
    await press('x');
    third!.focus();
    await press('x');
    expect(wrapper.find('tr[data-item-id="i3"]').classes()).toContain('selected');
    expect(wrapper.get('[role="toolbar"]').text()).toContain('2 selected');
    await press('p');
    await flush();
    expect((document.activeElement as HTMLElement).getAttribute('role')).toBe('combobox');
    [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((el) => el.textContent?.includes('Low'))!
      .click();
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i1', fields: { priority: 4 } }],
      ['updateItemFields', { item_id: 'i3', fields: { priority: 4 } }],
    ]);
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(false);
    expect(document.activeElement).toBe(titles()[2]);
    wrapper.unmount();
  });

  it("a row's checkbox selects it, and Escape clears the selection", async () => {
    const { wrapper, titles, press } = await open();
    await wrapper.get('tr[data-item-id="i2"] input.select').setValue(true);
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(true);
    titles()[1]!.focus();
    await press('Escape');
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(false);
    expect(document.activeElement).toBe(titles()[1]);
    wrapper.unmount();
  });

  it('J, K, Home and End move between rows', async () => {
    const { wrapper, titles, press } = await open();
    const [first, second, third] = titles();
    first!.focus();
    await press('j');
    expect(document.activeElement).toBe(second);
    await press('End');
    expect(document.activeElement).toBe(third);
    await press('k');
    expect(document.activeElement).toBe(second);
    await press('Home');
    expect(document.activeElement).toBe(first);
    wrapper.unmount();
  });

  it('I assigns the focused row to me; Backspace archives it and focus moves on', async () => {
    const { wrapper, engine, titles, press } = await open();
    const ids = () => wrapper.findAll('tbody tr').map((tr) => tr.attributes('data-item-id'));
    const before = ids();
    titles()[0]!.focus();
    await press('i');
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'assign',
      args: { item_id: before[0], assignee_actor_id: 'me' },
    });
    await vi.waitFor(() => expect(live()).toBe('Assigned 1 item to Ada.'));

    await press('Backspace');
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'archiveItem',
      args: { item_id: before[0] },
    });
    expect(ids()).toEqual(before.slice(1));
    await vi.waitFor(() => expect(document.activeElement).toBe(titles()[0]));
    wrapper.unmount();
  });

  it('E opens the rename dialog and D the due date dialog for the focused row', async () => {
    const { wrapper, titles, press } = await open();
    titles()[1]!.focus();
    const name = titles()[1]!.textContent;
    await press('e');
    expect(wrapper.get('dialog[open] input').element).toHaveProperty('value', name);
    await wrapper
      .findAll('dialog[open] button')
      .find((b) => b.text() === 'Cancel')!
      .trigger('click');
    await flush();
    titles()[1]!.focus();
    await press('d');
    expect(wrapper.get('dialog[open] h2').text()).toContain('WEB-');
    wrapper.unmount();
  });

  it('Ctrl+C copies the row reference, and Ctrl+Shift+C its link', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { wrapper, titles } = await open();
    const link = titles().find((a) => a.textContent?.trim() === 'Pick font')!;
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
