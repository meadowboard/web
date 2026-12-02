import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.default.todo', null, 'todo', 0],
      ['s2', null, 'Doing', 'in_progress', 1],
      ['s3', 'status.default.done', null, 'done', 2],
    ] as const
  ).map(([id, name_key, name, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name, category, position },
  })),
  ...(
    [
      ['i1', 1, 'Write copy', 's1', 'a1'],
      ['i2', 2, 'Pick font', 's1', 'a0'],
      ['i3', 3, 'Buy domain', 's3', 'a2'],
    ] as const
  ).map(([id, number, title, status_id, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id, rank, priority: 0, version: 5 },
  })),
];

const columnsOf = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('section.column').map((column) => ({
    heading: column.get('h2').text().replace(/\s+/g, ' '),
    cards: column.findAll('h3').map((h) => h.text()),
  }));

describe('BoardView', () => {
  it('shows one column per status in order, with cards by rank and counts', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records });
    expect(columnsOf(wrapper)).toEqual([
      { heading: 'To do 2 items', cards: ['Pick font', 'Write copy'] },
      { heading: 'Doing No items', cards: [] },
      { heading: 'Done 1 item', cards: ['Buy domain'] },
    ]);
    expect(document.title).toBe('Board · Website · Meadowboard');
    wrapper.unmount();
  });

  it('moves a card with its menu, queues setStatus against the confirmed version, and keeps focus', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/board', records });
    const card = () => wrapper.get('[data-item-id="i1"]');
    const trigger = card().get('[aria-haspopup="menu"]');
    expect(trigger.text()).toContain('Move Write copy');

    await trigger.trigger('click');
    await flush();
    const options = card().findAll('[role="menuitem"]');
    expect(options.map((o) => o.text())).toEqual(['Up one place', 'To Doing', 'To Done']);
    await options[1]!.trigger('click');
    await flush();

    expect(columnsOf(wrapper)[1]).toEqual({ heading: 'Doing 1 item', cards: ['Write copy'] });
    expect(engine.pendingMutations).toMatchObject([
      { name: 'setStatus', args: { item_id: 'i1', status_id: 's2' }, base: { item_version: 5 } },
    ]);
    expect(engine.get('item', 'i1')?.version).toBe(5);
    expect(document.activeElement).toBe(card().get('[aria-haspopup="menu"]').element);
    wrapper.unmount();
  });

  it('reorders a card within its column with moveItem, announces the place and keeps focus', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/board', records });
    const card = (id: string) => wrapper.get(`[data-item-id="${id}"]`);
    const menuOf = async (id: string) => {
      await card(id).get('[aria-haspopup="menu"]').trigger('click');
      await flush();
      return card(id).findAll('[role="menuitem"]');
    };

    // The first card can only go down; the last only up.
    const first = await menuOf('i2');
    expect(first.map((o) => o.text())).toEqual(['Down one place', 'To Doing', 'To Done']);
    await first[0]!.trigger('click');
    await flush();

    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Write copy', 'Pick font']);
    expect(engine.pendingMutations).toMatchObject([
      { name: 'moveItem', args: { item_id: 'i2', after_item_id: 'i1' } },
    ]);
    expect(engine.pendingMutations[0]).not.toHaveProperty('base.item_version');
    expect(document.activeElement).toBe(card('i2').get('[aria-haspopup="menu"]').element);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Moved Pick font to position 2 of 2.',
      ),
    );

    const last = await menuOf('i2');
    expect(last.map((o) => o.text())).toEqual(['Up one place', 'To Doing', 'To Done']);
    await last[0]!.trigger('click');
    await flush();

    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Pick font', 'Write copy']);
    expect(engine.pendingMutations[1]).toMatchObject({
      name: 'moveItem',
      args: { item_id: 'i2', after_item_id: null },
    });
    wrapper.unmount();
  });

  it('offers no reorder for a card alone in its column', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records });
    const card = wrapper.get('[data-item-id="i3"]');
    await card.get('[aria-haspopup="menu"]').trigger('click');
    await flush();
    expect(card.findAll('[role="menuitem"]').map((o) => o.text())).toEqual([
      'To To do',
      'To Doing',
    ]);
    wrapper.unmount();
  });

  it('links the list, board and settings views and marks the current one', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records });
    const views = wrapper.get('nav[aria-label="Views"]');
    expect(views.findAll('a').map((a) => [a.text(), a.attributes('aria-current')])).toEqual([
      ['List', undefined],
      ['Board', 'page'],
      ['Settings', undefined],
    ]);
    wrapper.unmount();
  });

  it('shows cards without Move menus when the project is archived', async () => {
    const archivedRecords = records.map((r) =>
      r.kind === 'project'
        ? { ...r, record: { ...r.record, archived_at: '2026-01-01T00:00:00Z' } }
        : r,
    );
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records: archivedRecords });
    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Pick font', 'Write copy']);
    expect(wrapper.find('[aria-haspopup="menu"]').exists()).toBe(false);
    wrapper.unmount();
  });
});
