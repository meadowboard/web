import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp, snapshotOf } from '../test-utils.ts';

const records = [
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
  ...(
    [
      ['i1', 1, 'Write copy', 's1', 'a1'],
      ['i2', 2, 'Pick font', 's1', 'a2'],
      ['i3', 3, 'Write tests', 's2', 'a3'],
    ] as const
  ).map(([id, number, title, status_id, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id, rank, priority: 0, version: 1 },
  })),
];

const withCycles = [
  ...records.map((r) =>
    r.kind === 'item' && r.record.id !== 'i2'
      ? { ...r, record: { ...r.record, cycle_id: r.record.id === 'i1' ? 'c1' : 'c2' } }
      : r,
  ),
  ...(
    [
      ['c1', 'Sprint 1', '2026-12-01'],
      ['c2', 'Sprint 2', '2026-12-15'],
    ] as const
  ).map(([id, name, starts_on]) => ({
    kind: 'cycle',
    record: { id, project_id: 'p1', name, starts_on, ends_on: starts_on, version: 1 },
  })),
];

const titles = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('tbody th').map((th) => th.text());

describe('list filters', () => {
  it('announces no count when the items change while no filter is set', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent ?? '';
    const before = live();
    await engine.applySnapshot(
      snapshotOf(
        records.filter((r) => r.record.id !== 'i3'),
        2,
      ),
    );
    await flush();
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font']);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(live()).toBe(before);
    wrapper.unmount();
  });

  it('filters by title, case-insensitively, and keeps the filter in the URL', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    await wrapper.get('input[type="search"]').setValue('WRITE');
    await flush();
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(router.currentRoute.value.query).toEqual({ q: 'WRITE' });
    expect(wrapper.get('caption').text()).toBe('Items in Website matching the filters, 2 items');
  });

  it('matches an exact item id', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?q=web-2', records });
    expect(titles(wrapper)).toEqual(['Pick font']);
  });

  it('filters by status and combines filters', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?q=write', records });
    await wrapper.get('form[role="search"] select').setValue('s2');
    await flush();
    expect(titles(wrapper)).toEqual(['Write tests']);
  });

  it('says when nothing matches', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?q=zzz', records });
    expect(wrapper.find('table').exists()).toBe(false);
    expect(wrapper.text()).toContain('No items match these filters.');
  });

  it('filters by cycle or by no cycle, and keeps the filter in the URL', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: withCycles });
    const select = wrapper.get('form[role="search"] select[id$="-cycle"]');
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'All cycles',
      'No cycle',
      'Sprint 1 (Dec 1, 2026)',
      'Sprint 2 (Dec 15, 2026)',
    ]);
    await select.setValue('c2');
    await flush();
    expect(titles(wrapper)).toEqual(['Write tests']);
    expect(router.currentRoute.value.query).toEqual({ cycle: 'c2' });
    await select.setValue('none');
    await flush();
    expect(titles(wrapper)).toEqual(['Pick font']);
    wrapper.unmount();
  });

  it('offers no cycle filter when the project has no cycles', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(wrapper.find('form[role="search"] select[id$="-cycle"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('sorts by a column header: ascending, descending, then manual order', async () => {
    const sortable = records.map((r) =>
      r.kind === 'item'
        ? {
            ...r,
            record: { ...r.record, priority: { i1: 3, i2: 0, i3: 1 }[r.record.id as 'i1'] },
          }
        : r,
    );
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: sortable });
    const header = (name: string) =>
      wrapper.findAll('thead th').find((th) => th.text().startsWith(name))!;
    expect(header('Labels').find('button').exists()).toBe(false);
    expect(header('Priority').attributes('aria-sort')).toBeUndefined();

    await header('Priority').get('button').trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ sort: 'priority' });
    expect(header('Priority').attributes('aria-sort')).toBe('ascending');
    // Urgent first, no priority last.
    expect(titles(wrapper)).toEqual(['Write tests', 'Write copy', 'Pick font']);

    await header('Priority').get('button').trigger('click');
    await flush();
    expect(header('Priority').attributes('aria-sort')).toBe('descending');
    expect(titles(wrapper)).toEqual(['Pick font', 'Write copy', 'Write tests']);

    await header('Priority').get('button').trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({});
    expect(header('Priority').attributes('aria-sort')).toBeUndefined();
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font', 'Write tests']);
    wrapper.unmount();
  });

  it.each([
    ['title', ['Pick font', 'Write copy', 'Write tests']],
    ['-id', ['Write tests', 'Pick font', 'Write copy']],
    ['-status', ['Write tests', 'Write copy', 'Pick font']],
    ['unknown', ['Write copy', 'Pick font', 'Write tests']],
  ])('sorts by ?sort=%s from the URL', async (sort, expected) => {
    const { wrapper } = await mountApp({ path: `/projects/WEB?sort=${sort}`, records });
    expect(titles(wrapper)).toEqual(expected);
    wrapper.unmount();
  });

  it('shows the assignee and sorts by name, unassigned last', async () => {
    const assigned = [
      ...records.map((r) =>
        r.kind === 'item' && r.record.id !== 'i2'
          ? {
              ...r,
              record: { ...r.record, assignee_actor_id: r.record.id === 'i1' ? 'a1' : 'a2' },
            }
          : r,
      ),
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Zoe' } },
      { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Ada bot' } },
    ];
    const { wrapper } = await mountApp({ path: '/projects/WEB?sort=assignee', records: assigned });
    const rows = wrapper
      .findAll('tbody tr')
      .map((row) => row.findAll('th, td').map((cell) => cell.text()));
    expect(rows.map((row) => [row[1], row[3]])).toEqual([
      ['Write tests', 'Ada bot'],
      ['Write copy', 'Zoe'],
      ['Pick font', ''],
    ]);
    wrapper.unmount();

    const descending = await mountApp({ path: '/projects/WEB?sort=-assignee', records: assigned });
    expect(titles(descending.wrapper)).toEqual(['Pick font', 'Write copy', 'Write tests']);
    descending.wrapper.unmount();
  });

  it('filters by label, and offers no label filter without labels', async () => {
    const withLabels = [
      ...records.map((r) =>
        r.kind === 'item' && r.record.id !== 'i2'
          ? {
              ...r,
              record: { ...r.record, label_ids: r.record.id === 'i1' ? ['l1', 'l2'] : ['l2'] },
            }
          : r,
      ),
      { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' } },
      {
        kind: 'label',
        record: { id: 'l2', project_id: 'p1', name: 'Accessibility', color: 'teal' },
      },
      { kind: 'label', record: { id: 'l3', project_id: 'p2', name: 'Elsewhere', color: 'gray' } },
    ];
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: withLabels });
    const select = wrapper.get('form[role="search"] select[id$="-label"]');
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'All labels',
      'Accessibility',
      'Bug',
    ]);
    await select.setValue('l1');
    await flush();
    expect(titles(wrapper)).toEqual(['Write copy']);
    expect(router.currentRoute.value.query).toEqual({ label: 'l1' });
    await select.setValue('l2');
    await flush();
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    wrapper.unmount();

    const plain = await mountApp({ path: '/projects/WEB', records });
    expect(plain.wrapper.find('form[role="search"] select[id$="-label"]').exists()).toBe(false);
    plain.wrapper.unmount();
  });
  it('filters by assignee, grouped by kind, including unassigned items', async () => {
    const withAssignees = [
      ...records.map((r) =>
        r.kind === 'item' && r.record.id !== 'i2'
          ? {
              ...r,
              record: { ...r.record, assignee_actor_id: r.record.id === 'i1' ? 'a1' : 'a2' },
            }
          : r,
      ),
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Zoe' } },
      { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Triage bot' } },
      { kind: 'actor', record: { id: 'a3', kind: 'human', display_name: 'Adam' } },
    ];
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB',
      records: withAssignees,
    });
    const select = wrapper.get('form[role="search"] select[id$="-assignee"]');
    expect(select.findAll('optgroup').map((g) => g.attributes('label'))).toEqual([
      'People',
      'Agents',
    ]);
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'All assignees',
      'Unassigned',
      'Adam',
      'Zoe',
      'Triage bot',
    ]);
    await select.setValue('a2');
    await flush();
    expect(titles(wrapper)).toEqual(['Write tests']);
    expect(router.currentRoute.value.query).toEqual({ assignee: 'a2' });
    await select.setValue('none');
    await flush();
    expect(titles(wrapper)).toEqual(['Pick font']);
    await select.setValue('a3');
    await flush();
    expect(wrapper.text()).toContain('No items match');
    wrapper.unmount();

    const plain = await mountApp({ path: '/projects/WEB', records });
    expect(plain.wrapper.find('form[role="search"] select[id$="-assignee"]').exists()).toBe(false);
    plain.wrapper.unmount();
  });
  it('clears every filter but keeps the sort, and moves focus to the search', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB?q=write&status=s1&cycle=c1&sort=-title',
      records: withCycles,
    });
    expect(titles(wrapper)).toEqual(['Write copy']);
    const clear = wrapper
      .findAll('form[role="search"] button')
      .find((b) => b.text() === 'Clear filters')!;
    await clear.trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ sort: '-title' });
    expect(titles(wrapper)).toEqual(['Write tests', 'Write copy', 'Pick font']);
    expect(document.activeElement).toBe(wrapper.get('input[type="search"]').element);
    expect(wrapper.findAll('form[role="search"] button').map((b) => b.text())).not.toContain(
      'Clear filters',
    );
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Filters cleared. 3 items.',
      ),
    );
    wrapper.unmount();
  });
  it('filters by priority, most urgent first and "no priority" last', async () => {
    const prioritised = records.map((r) =>
      r.kind === 'item'
        ? { ...r, record: { ...r.record, priority: { i1: 2, i2: 0, i3: 2 }[r.record.id] } }
        : r,
    );
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: prioritised });
    const select = wrapper.get('form[role="search"] select[id$="-priority"]');
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'All priorities',
      'Urgent',
      'High',
      'Medium',
      'Low',
      'No priority',
    ]);
    await select.setValue('2');
    await flush();
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(router.currentRoute.value.query).toEqual({ priority: '2' });
    await select.setValue('0');
    await flush();
    expect(titles(wrapper)).toEqual(['Pick font']);
    wrapper.unmount();
  });
});
