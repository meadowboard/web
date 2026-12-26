import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp, snapshotOf } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', null, 'todo', 0],
      ['s2', null, 'Doing', 'in_progress', 1],
      ['s3', 'status.done', null, 'done', 2],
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

  it('announces no count when the cards change while no filter is set', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/board', records });
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent ?? '';
    const before = live();
    await engine.applySnapshot(
      snapshotOf(
        records.filter((r) => r.record.id !== 'i3'),
        2,
      ),
    );
    await flush();
    expect(columnsOf(wrapper)[2]?.cards).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(live()).toBe(before);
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

  it('shows item limits on columns, and warns when a move passes one', async () => {
    const limited = records.map((r) =>
      r.kind === 'status' && r.record.id !== 's3'
        ? { ...r, record: { ...r.record, wip_limit: 1 } }
        : r,
    );
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records: limited });
    expect(columnsOf(wrapper).map((c) => c.heading)).toEqual([
      'To do 2 items, over the limit of 1',
      'Doing No items, limit 1',
      'Done 1 item',
    ]);
    const counts = wrapper.findAll('section.column h2 .count');
    expect(counts.map((c) => c.classes('over'))).toEqual([true, false, false]);

    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
    const move = async (id: string) => {
      const link = wrapper.get(`[data-item-id="${id}"] .card-title a`).element as HTMLElement;
      link.focus();
      link.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }),
      );
      await flush();
    };
    await move('i2');
    await vi.waitFor(() => expect(live()).toBe('Moved Pick font to Doing.'));
    expect(
      columnsOf(wrapper)
        .map((c) => c.heading)
        .slice(0, 2),
    ).toEqual(['To do 1 item, limit 1', 'Doing 1 item, limit 1']);
    // A second item passes Doing's limit: the move still happens, with a warning.
    await move('i1');
    await vi.waitFor(() =>
      expect(live()).toBe('Moved Write copy to Doing, which is now over its limit of 1.'),
    );
    expect(columnsOf(wrapper)[1]!.heading).toBe('Doing 2 items, over the limit of 1');
    wrapper.unmount();
  });

  it('moves a card with Alt and the arrow keys and keeps focus where it was', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/board', records });
    const title = (id: string) =>
      wrapper.get(`[data-item-id="${id}"] .card-title a`).element as HTMLElement;
    const press = async (element: HTMLElement, key: string, shiftKey = false) => {
      element.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          altKey: true,
          shiftKey,
          bubbles: true,
          cancelable: true,
        }),
      );
      await flush();
    };

    title('i2').focus();
    await press(title('i2'), 'ArrowDown');
    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Write copy', 'Pick font']);
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'moveItem',
      args: { item_id: 'i2', after_item_id: 'i1' },
    });
    expect(document.activeElement).toBe(title('i2'));

    // Already last: nothing changes.
    await press(title('i2'), 'ArrowDown');
    expect(engine.pendingMutations).toHaveLength(1);

    await press(title('i2'), 'ArrowUp', true);
    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Pick font', 'Write copy']);
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'moveItem',
      args: { item_id: 'i2', after_item_id: null },
    });

    await press(title('i2'), 'ArrowRight');
    expect(columnsOf(wrapper)[1]).toEqual({ heading: 'Doing 1 item', cards: ['Pick font'] });
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setStatus',
      args: { item_id: 'i2', status_id: 's2' },
      base: { item_version: 5 },
    });
    expect(document.activeElement).toBe(title('i2'));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Moved Pick font to Doing.',
      ),
    );

    await press(title('i2'), 'ArrowLeft');
    expect(columnsOf(wrapper)[0]!.cards).toContain('Pick font');

    // From the menu button, too, without opening the menu; and not past the first column.
    const button = wrapper.get('[data-item-id="i2"] [aria-haspopup="menu"]').element as HTMLElement;
    button.focus();
    const count = engine.pendingMutations.length;
    await press(button, 'ArrowLeft');
    expect(engine.pendingMutations).toHaveLength(count);
    await press(button, 'ArrowDown');
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
    expect(engine.pendingMutations).toHaveLength(count + 1);
    expect(document.activeElement).toBe(
      wrapper.get('[data-item-id="i2"] [aria-haspopup="menu"]').element,
    );
    wrapper.unmount();
  });

  it('moves focus between cards with J and K, the arrow keys, and Home and End', async () => {
    const more = [
      ...records,
      {
        kind: 'item',
        record: {
          id: 'i4',
          project_id: 'p1',
          number: 4,
          title: 'Write tests',
          status_id: 's1',
          rank: 'a3',
          priority: 0,
          version: 5,
        },
      },
    ];
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records: more });
    const title = (id: string) =>
      wrapper.get(`[data-item-id="${id}"] .card-title a`).element as HTMLElement;
    const press = async (key: string) => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await flush();
    };
    // To do: Pick font (i2), Write copy (i1), Write tests (i4). Done: Buy domain (i3).
    (document.activeElement as HTMLElement | null)?.blur();
    await press('j');
    expect(document.activeElement).toBe(title('i2'));
    await press('j');
    expect(document.activeElement).toBe(title('i1'));
    await press('ArrowDown');
    expect(document.activeElement).toBe(title('i4'));
    await press('j');
    expect(document.activeElement).toBe(title('i4'));
    await press('Home');
    expect(document.activeElement).toBe(title('i2'));
    await press('End');
    expect(document.activeElement).toBe(title('i4'));
    await press('k');
    expect(document.activeElement).toBe(title('i1'));
    await press('ArrowUp');
    expect(document.activeElement).toBe(title('i2'));
    // Right skips the empty Doing column and lands on the card at the nearest place.
    await press('End');
    await press('ArrowRight');
    expect(document.activeElement).toBe(title('i3'));
    await press('ArrowRight');
    expect(document.activeElement).toBe(title('i3'));
    await press('ArrowLeft');
    expect(document.activeElement).toBe(title('i2'));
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

  it('links the list and board views and marks the current one; settings are in More', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records });
    const views = wrapper.get('nav[aria-label="Views"]');
    expect(views.findAll('a').map((a) => [a.text(), a.attributes('aria-current')])).toEqual([
      ['List', undefined],
      ['Backlog', undefined],
      ['Board', 'page'],
      ['Table', undefined],
      ['Timeline', undefined],
      ['Calendar', undefined],
    ]);
    const more = wrapper.get('.top-bar [aria-haspopup="menu"]');
    expect(more.text()).toBe('More project actions');
    await more.trigger('click');
    await flush();
    expect(wrapper.findAll('.top-bar [role="menuitem"]').map((item) => item.text())).toEqual([
      'Updates',
      'Documents',
      'Cycles',
      'Releases',
      'Insights',
      'Settings',
      'Copy link',
    ]);
    wrapper.unmount();
  });

  it('stars the project as a synced favourite, and unstars it', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/board', records });
    const star = wrapper.get('button[aria-label="Add to favourites"]');
    expect(star.attributes('aria-pressed')).toBe('false');
    await star.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setFavorites',
      args: { favorites: [{ kind: 'project', id: 'p1' }] },
    });
    expect(star.attributes('aria-pressed')).toBe('true');
    await star.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setFavorites',
      args: { favorites: [] },
    });
    expect(star.attributes('aria-pressed')).toBe('false');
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
    // A column can still be collapsed, but nothing offers to change or add items.
    const cardMenus = wrapper
      .findAll('[aria-haspopup="menu"]')
      .filter((button) => !button.element.closest('.top-bar, .view-bar, .column-head'));
    expect(cardMenus).toEqual([]);
    expect(wrapper.html()).not.toContain('Add an item to');
    wrapper.unmount();
  });
});

describe('BoardView filters', () => {
  const withCycle = [
    ...records.map((r) =>
      r.kind === 'item' && r.record.id !== 'i2'
        ? { ...r, record: { ...r.record, cycle_id: 'c1' } }
        : r,
    ),
    {
      kind: 'cycle',
      record: {
        id: 'c1',
        project_id: 'p1',
        name: 'Sprint 1',
        starts_on: '2026-12-01',
        ends_on: '2026-12-14',
        version: 1,
      },
    },
  ];

  it('filters cards by cycle and search, keeping columns and counts', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB/board?cycle=c1',
      records: withCycle,
    });
    expect(columnsOf(wrapper)).toEqual([
      { heading: 'To do 1 item', cards: ['Write copy'] },
      { heading: 'Doing No items', cards: [] },
      { heading: 'Done 1 item', cards: ['Buy domain'] },
    ]);
    // The board has no status filter: statuses are its columns.
    await wrapper.get('.filter-menu button').trigger('click');
    await flush();
    expect(wrapper.findAll('.filter-menu .mb-menu-button__label').map((l) => l.text())).toEqual([
      'Title contains',
      'Assignee',
      'Priority',
      'Cycle',
      'Time in status',
      'Clear filters',
    ]);
    await wrapper
      .findAll('.filter-menu [role="menuitem"]')
      .find((i) => i.text() === 'Title contains')!
      .trigger('click');
    await flush();
    await wrapper.get('input[type="search"]').setValue('buy');
    await flush();
    expect(columnsOf(wrapper).map((c) => c.cards)).toEqual([[], [], ['Buy domain']]);
    expect(router.currentRoute.value.query).toEqual({ cycle: 'c1', q: 'buy' });
    wrapper.unmount();
  });

  it('moves up relative to the cards that are shown', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/board?cycle=none',
      records: [
        ...withCycle,
        {
          kind: 'item',
          record: {
            id: 'i4',
            project_id: 'p1',
            number: 4,
            title: 'Hidden',
            status_id: 's1',
            rank: 'a05',
            cycle_id: 'c1',
            priority: 0,
            version: 1,
          },
        },
        {
          kind: 'item',
          record: {
            id: 'i5',
            project_id: 'p1',
            number: 5,
            title: 'Shown',
            status_id: 's1',
            rank: 'a1',
            priority: 0,
            version: 1,
          },
        },
      ],
    });
    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Pick font', 'Shown']);
    const card = () => wrapper.get('[data-item-id="i5"]');
    await card().get('[aria-haspopup="menu"]').trigger('click');
    await flush();
    await card()
      .findAll('[role="menuitem"]')
      .find((o) => o.text() === 'Up one place')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['moveItem', { item_id: 'i5', after_item_id: null }],
    ]);
    expect(columnsOf(wrapper)[0]!.cards).toEqual(['Shown', 'Pick font']);
    wrapper.unmount();
  });

  it('keeps the search and cycle filters when switching to the list', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?cycle=c1&q=copy',
      records: withCycle,
    });
    const tab = wrapper.findAll('a').find((a) => a.text() === 'List')!;
    expect(tab.attributes('href')).toBe('/projects/WEB?q=copy&cycle=c1');
    wrapper.unmount();
  });

  it('filters cards by label and keeps it when switching to the list', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?label=l1',
      records: [
        ...records.map((r) =>
          r.kind === 'item' && r.record.id === 'i3'
            ? { ...r, record: { ...r.record, label_ids: ['l1'] } }
            : r,
        ),
        { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' } },
      ],
    });
    expect(columnsOf(wrapper).map((c) => c.cards)).toEqual([[], [], ['Buy domain']]);
    const tab = wrapper.findAll('a').find((a) => a.text() === 'List')!;
    expect(tab.attributes('href')).toBe('/projects/WEB?label=l1');
    wrapper.unmount();
  });
  it('filters cards by assignee and keeps it when switching to the list', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?assignee=a1',
      records: [
        ...records.map((r) =>
          r.kind === 'item' && r.record.id === 'i3'
            ? { ...r, record: { ...r.record, assignee_actor_id: 'a1' } }
            : r,
        ),
        { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Alex' } },
      ],
    });
    expect(columnsOf(wrapper).map((c) => c.cards)).toEqual([[], [], ['Buy domain']]);
    const tab = wrapper.findAll('a').find((a) => a.text() === 'List')!;
    expect(tab.attributes('href')).toBe('/projects/WEB?assignee=a1');
    wrapper.unmount();
  });
  it('names the assignee on a card', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board',
      records: [
        ...records.map((r) =>
          r.kind === 'item' && r.record.id === 'i3'
            ? { ...r, record: { ...r.record, assignee_actor_id: 'a1' } }
            : r,
        ),
        { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Alex' } },
      ],
    });
    const metas = wrapper.findAll('.card-meta').map((m) => m.text());
    expect(metas.filter((m) => m.includes('Assigned to'))).toEqual([
      expect.stringContaining('Assigned to Alex'),
    ]);
    wrapper.unmount();
  });
  it('clears its filters from the Filter menu, which offers it only while filtering', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/board?q=domain', records });
    const menuLabels = async () => {
      await wrapper.get('.filter-menu button').trigger('click');
      await flush();
      return wrapper.findAll('.filter-menu .mb-menu-button__label').map((l) => l.text());
    };
    expect(columnsOf(wrapper).map((c) => c.cards)).toEqual([[], [], ['Buy domain']]);
    expect(await menuLabels()).toContain('Clear filters');
    await wrapper
      .findAll('.filter-menu [role="menuitem"]')
      .find((i) => i.get('.mb-menu-button__label').text() === 'Clear filters')!
      .trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({});
    expect(await menuLabels()).not.toContain('Clear filters');
    await wrapper.get('.filter-menu button').trigger('click');
    expect(document.activeElement).toBe(wrapper.get('.filter-menu button').element);
    wrapper.unmount();
  });
  it('filters cards by priority and keeps it when switching to the list', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?priority=1',
      records: records.map((r) =>
        r.kind === 'item' && r.record.id === 'i3'
          ? { ...r, record: { ...r.record, priority: 1 } }
          : r,
      ),
    });
    expect(columnsOf(wrapper).map((c) => c.cards)).toEqual([[], [], ['Buy domain']]);
    const tab = wrapper.findAll('a').find((a) => a.text() === 'List')!;
    expect(tab.attributes('href')).toBe('/projects/WEB?priority=1');
    wrapper.unmount();
  });
});
