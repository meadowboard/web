import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { resetUndoForTests } from '../undo.ts';

const statuses = (
  [
    ['s1', 'status.backlog', 'backlog', 0],
    ['s2', 'status.in_progress', 'in_progress', 1],
    ['s3', 'status.done', 'done', 2],
    ['s4', 'status.todo', 'todo', 3],
  ] as const
).map(([id, name_key, category, position]) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key, name: null, category, position },
}));

const item = (id: string, number: number, title: string, status_id: string, rank: string) => ({
  kind: 'item',
  record: { id, project_id: 'p1', number, title, status_id, rank, priority: 0, version: 1 },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...statuses,
  item('i1', 1, 'Write copy', 's2', 'a1'),
  item('i2', 2, 'Pick font', 's1', 'a2'),
  item('i3', 3, 'Ship it', 's3', 'a3'),
  item('i4', 12, 'Fix nav', 's2', 'a4'),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const groups = (wrapper: Wrapper) =>
  wrapper.findAll('.item-list section').map((section) => ({
    heading: section.get('h2').text(),
    expanded: section.get('h2 button').attributes('aria-expanded'),
    hidden: section.get('ul').attributes('hidden') !== undefined,
    titles: section.findAll('a.title').map((a) => a.text()),
  }));

describe('item list', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('caps a long group, shows more on request and moves focus to the first new row', async () => {
    const many = Array.from({ length: 70 }, (_, n) =>
      item(`m${n}`, n + 20, `Task ${n}`, 's1', `b${String(n).padStart(2, '0')}`),
    );
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: [...records, ...many] });
    const backlog = () => wrapper.findAll('.item-list section')[0]!;
    const titles = () => backlog().findAll('a.title');
    expect(titles()).toHaveLength(50);
    expect(backlog().get('.group-count').text()).toBe('71');

    const more = () => backlog().find('.show-more button');
    expect(more().text()).toBe('Show 21 more');
    await more().trigger('click');
    await flush();
    expect(titles()).toHaveLength(71);
    expect(document.activeElement).toBe(titles()[50]!.element);
    expect(more().exists()).toBe(false);
  });

  it('shows a row that moved past the cap', async () => {
    const many = Array.from({ length: 70 }, (_, n) =>
      item(`m${n}`, n + 20, `Task ${n}`, 's1', `b${String(n).padStart(2, '0')}`),
    );
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: [...records, ...many] });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Task 3')!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true });
    await flush();
    expect(document.activeElement?.textContent).toBe('Task 3');
  });

  it('moves a row with Alt+arrows, keeps focus on it, announces it and offers Undo', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const link = (title: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === title)!;
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

    (link('Fix nav').element as HTMLElement).focus();
    await link('Fix nav').trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['moveItem', { item_id: 'i4', after_item_id: null }],
    ]);
    expect(groups(wrapper)[1]!.titles).toEqual(['Fix nav', 'Write copy']);
    expect(document.activeElement?.textContent).toBe('Fix nav');
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-12 to the top of In progress.'));

    // Already at the top: nothing is sent, and it says so.
    await link('Fix nav').trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(engine.pendingMutations).toHaveLength(1);
    await vi.waitFor(() => expect(live()).toBe('Already at the top of In progress.'));

    // Alt+Shift+Down: to the bottom of the group.
    await link('Fix nav').trigger('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true });
    await flush();
    expect(engine.pendingMutations.at(-1)!.args).toEqual({ item_id: 'i4', after_item_id: 'i1' });
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-12 after WEB-1 in In progress.'));

    // Undo puts it back after the item that was before it in its status.
    await wrapper.findAll('.mb-toast-action').at(-1)!.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)!.args).toEqual({ item_id: 'i4', after_item_id: null });
    expect(groups(wrapper)[1]!.titles).toEqual(['Fix nav', 'Write copy']);
    wrapper.unmount();
  });

  it('offers Peek, copying and the moves in each row menu, with the impossible ones unavailable', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const row = wrapper.findAll('.item-list li.row').find((r) => r.text().includes('Write copy'))!;
    expect(row.get('.row-menu button').text()).toBe('More for WEB-1');
    await row.get('.row-menu button').trigger('click');
    const items = row.findAll('[role="menuitem"]');
    expect(
      items.map((i) => [i.get('.mb-menu-button__label').text(), i.attributes('aria-disabled')]),
    ).toEqual([
      // The test window is wide enough for the panel beside the list.
      ['Peek', undefined],
      ['Copy reference', undefined],
      ['Copy link', undefined],
      ['Move to top', 'true'],
      ['Move up', 'true'],
      ['Move down', undefined],
      ['Move to bottom', undefined],
    ]);
    await items[5]!.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { item_id: 'i1', after_item_id: 'i4' },
    ]);
    wrapper.unmount();
  });

  it('copies the reference with Ctrl+C on a row, and the link with Ctrl+Shift+C', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Write copy')!;
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

    await link.trigger('keydown', { key: 'c', ctrlKey: true });
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('WEB-1');
    await vi.waitFor(() => expect(live()).toBe('Copied WEB-1.'));

    await link.trigger('keydown', { key: 'C', ctrlKey: true, shiftKey: true });
    await flush();
    expect(writeText).toHaveBeenLastCalledWith(
      new URL(link.attributes('href')!, location.href).href,
    );
    await vi.waitFor(() => expect(live()).toBe('Link copied.'));

    // Selected text is copied as usual.
    const selection = window.getSelection()!;
    selection.selectAllChildren(link.element);
    await link.trigger('keydown', { key: 'c', ctrlKey: true });
    expect(writeText).toHaveBeenCalledTimes(2);
    selection.removeAllRanges();

    wrapper.unmount();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('does not move rows while the list is sorted, and says how to', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?sort=title', records });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Fix nav')!;
    await link.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations).toHaveLength(0);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Sorted by Title. Switch to manual order to reorder.',
      ),
    );
    wrapper.unmount();
  });

  it('offers no moves in an archived project', async () => {
    const archived = records.map((r) =>
      r.kind === 'project'
        ? { ...r, record: { ...r.record, archived_at: '2026-12-01T00:00:00Z' } }
        : r,
    );
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: archived });
    // The row menu only offers to peek and to copy.
    await wrapper.get('.row-menu button').trigger('click');
    expect(
      wrapper.findAll('[role="menuitem"] .mb-menu-button__label').map((l) => l.text()),
    ).toEqual(['Peek', 'Copy reference', 'Copy link']);
    await wrapper.get('.row-menu button').trigger('click');
    const link = wrapper.get('.item-list a.title');
    await link.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations).toHaveLength(0);
    wrapper.unmount();
  });

  it('groups items by status in workflow order, hides empty groups and folds done work', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(groups(wrapper)).toEqual([
      { heading: 'Backlog1', expanded: 'true', hidden: false, titles: ['Pick font'] },
      {
        heading: 'In progress2',
        expanded: 'true',
        hidden: false,
        titles: ['Write copy', 'Fix nav'],
      },
      { heading: 'Done1', expanded: 'false', hidden: true, titles: ['Ship it'] },
    ]);
    // Each group is a section named by its heading, holding a list.
    const section = wrapper.get('.item-list section');
    expect(section.attributes('aria-labelledby')).toBe(section.get('h2').attributes('id'));
    expect(section.get('h2 button').attributes('aria-controls')).toBe(
      section.get('ul').attributes('id'),
    );
    wrapper.unmount();
  });

  it('folds and unfolds a group with its heading button', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const [backlog, , done] = wrapper.findAll('.item-list h2 button');
    await done!.trigger('click');
    await backlog!.trigger('click');
    expect(groups(wrapper).map((g) => [g.expanded, g.hidden])).toEqual([
      ['false', true],
      ['true', false],
      ['true', false],
    ]);
    wrapper.unmount();
  });

  it('opens every group while the list is filtered by status', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?status=s3', records });
    expect(groups(wrapper)).toEqual([
      { heading: 'Done1', expanded: 'true', hidden: false, titles: ['Ship it'] },
    ]);
    wrapper.unmount();
  });

  it('gives every reference the width of the widest one, so titles line up', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(wrapper.get('.item-list').attributes('style')).toContain('--ref-width: 6ch');
    wrapper.unmount();
  });

  it('moves between titles across groups with J, K and the arrow keys, skipping folded ones', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const links = () => wrapper.findAll('.item-list a.title');
    const focused = () => document.activeElement?.textContent;

    // With nothing focused, J puts the cursor on the first title.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    expect(focused()).toBe('Pick font');

    await links()[0]!.trigger('keydown', { key: 'j' });
    expect(focused()).toBe('Write copy');
    await links()[1]!.trigger('keydown', { key: 'ArrowDown' });
    expect(focused()).toBe('Fix nav');
    // The done group is folded, so the cursor stops at the last open row.
    await links()[2]!.trigger('keydown', { key: 'j' });
    expect(focused()).toBe('Fix nav');
    await links()[2]!.trigger('keydown', { key: 'k' });
    expect(focused()).toBe('Write copy');
    await links()[1]!.trigger('keydown', { key: 'Home' });
    expect(focused()).toBe('Pick font');
    await links()[0]!.trigger('keydown', { key: 'End' });
    expect(focused()).toBe('Fix nav');
    // Modified keys are left alone.
    await links()[2]!.trigger('keydown', { key: 'ArrowUp', ctrlKey: true });
    expect(focused()).toBe('Fix nav');
    wrapper.unmount();
  });

  it('lets J and K work from a row checkbox, but leaves the arrow keys to it', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const box = wrapper.get('.item-list input[aria-label="Select WEB-1 Write copy"]');
    (box.element as HTMLInputElement).focus();
    await box.trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(box.element);
    await box.trigger('keydown', { key: 'j' });
    expect(document.activeElement?.textContent).toBe('Fix nav');
    wrapper.unmount();
  });

  it('does not take J while typing in the title filter', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?q=e', records });
    const search = wrapper.get('input[type="search"]');
    (search.element as HTMLInputElement).focus();
    await search.trigger('keydown', { key: 'j' });
    expect(document.activeElement).toBe(search.element);
    wrapper.unmount();
  });

  it('shows two labels and sums up the rest, while keeping every name in the text', async () => {
    const labelled = [
      ...records.map((r) =>
        r.record.id === 'i1' ? { ...r, record: { ...r.record, label_ids: ['l1', 'l2', 'l3'] } } : r,
      ),
      ...(['Bug', 'Docs', 'Web'] as const).map((name, index) => ({
        kind: 'label',
        record: { id: `l${index + 1}`, project_id: 'p1', name, color: 'teal' },
      })),
    ];
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: labelled });
    await flush();
    const row = wrapper
      .findAll('.item-list li.row')
      .find((li) => li.text().includes('Write copy'))!;
    expect(row.findAll('.labels li').map((li) => li.text())).toEqual(['Bug', 'Docs', 'Web']);
    expect(row.get('.more-labels').text()).toBe('+1');
    expect(row.get('.more-labels').attributes('aria-hidden')).toBe('true');
    wrapper.unmount();
  });
});
