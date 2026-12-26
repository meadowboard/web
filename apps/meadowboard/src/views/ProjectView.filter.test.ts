import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp, snapshotOf } from '../test-utils.ts';

// Every test's page goes away after it, so no earlier page still listens for keys.
enableAutoUnmount(afterEach);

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

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

/** Opens the Filter menu and chooses a field, which opens that field's picker. */
async function addFilter(wrapper: Wrapper, field: string) {
  await wrapper.get('.filter-menu button').trigger('click');
  await flush();
  const item = wrapper
    .findAll('.filter-menu [role="menuitem"]')
    .find((i) => i.get('.mb-menu-button__label').text() === field);
  if (!item) throw new Error(`no filter field ${field}`);
  await item.trigger('click');
  await flush();
}

const filterFields = async (wrapper: Wrapper) => {
  await wrapper.get('.filter-menu button').trigger('click');
  await flush();
  const fields = wrapper
    .findAll('.filter-menu .mb-menu-button__label')
    .map((label) => label.text());
  await wrapper.get('.filter-menu button').trigger('click');
  return fields;
};

const chip = (wrapper: Wrapper, field: string) => wrapper.get(`.chip[data-field="${field}"]`);
const pickerOptions = (wrapper: Wrapper, field: string) =>
  chip(wrapper, field)
    .findAll('[role="option"]')
    .map((o) => o.get('.mb-picker__label').text());

/** Toggles an option in the open picker of a filter chip. */
async function pick(wrapper: Wrapper, field: string, label: string) {
  const option = chip(wrapper, field)
    .findAll('[role="option"]')
    .find((o) => o.get('.mb-picker__label').text() === label);
  if (!option) throw new Error(`no option ${label}`);
  await option.trigger('click');
  await flush();
}

async function display(wrapper: Wrapper, label: string) {
  await wrapper.get('.display-menu button').trigger('click');
  await flush();
  const item = wrapper
    .findAll('.display-menu [role="menuitemradio"]')
    .find((i) => i.get('.mb-menu-button__label').text() === label)!;
  await item.trigger('click');
  await flush();
}

const titles = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('.item-list a.title').map((link) => link.text());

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
    await addFilter(wrapper, 'Title contains');
    expect(document.activeElement).toBe(wrapper.get('input[type="search"]').element);
    await wrapper.get('input[type="search"]').setValue('WRITE');
    await flush();
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(router.currentRoute.value.query).toEqual({ q: 'WRITE' });
    expect(wrapper.get('.item-list').attributes('aria-label')).toBe(
      'Items in Website matching the filters, 2 items',
    );
  });

  it('matches an exact item id', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?q=web-2', records });
    expect(titles(wrapper)).toEqual(['Pick font']);
  });

  it('filters by status and combines filters', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB?q=write', records });
    await addFilter(wrapper, 'Status');
    expect(pickerOptions(wrapper, 'status')).toEqual(['To do', 'Done']);
    await pick(wrapper, 'status', 'Done');
    expect(titles(wrapper)).toEqual(['Write tests']);
    await pick(wrapper, 'status', 'To do');
    expect(router.currentRoute.value.query).toEqual({ q: 'write', status: 's2,s1' });
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(chip(wrapper, 'status').get('.chip-value').text()).toBe('To do or Done');
  });

  it('says when nothing matches, and clears the filters from there', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB?q=zzz', records });
    expect(wrapper.find('.item-list').exists()).toBe(false);
    const empty = wrapper.get('.empty-state');
    expect(empty.get('h2').text()).toBe('No items match these filters');
    await empty.get('button').trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({});
    expect(titles(wrapper).length).toBeGreaterThan(0);
  });

  it('filters by cycle or by no cycle, and keeps the filter in the URL', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: withCycles });
    await addFilter(wrapper, 'Cycle');
    expect(pickerOptions(wrapper, 'cycle')).toEqual(['No cycle', 'Sprint 1', 'Sprint 2']);
    await pick(wrapper, 'cycle', 'Sprint 2');
    expect(titles(wrapper)).toEqual(['Write tests']);
    expect(router.currentRoute.value.query).toEqual({ cycle: 'c2' });
    await pick(wrapper, 'cycle', 'Sprint 2');
    await pick(wrapper, 'cycle', 'No cycle');
    expect(titles(wrapper)).toEqual(['Pick font']);
    wrapper.unmount();
  });

  it('offers no cycle filter when the project has no cycles', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(await filterFields(wrapper)).toEqual([
      'Title contains',
      'Status',
      'Assignee',
      'Priority',
      'Time in status',
    ]);
    wrapper.unmount();
  });

  it('filters by time in status, counting unmoved items from creation', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T09:00:00Z'), toFake: ['Date'] });
    const dated = records.map((r) =>
      r.kind === 'item'
        ? {
            ...r,
            record: {
              ...r.record,
              created_at: {
                i1: '2026-12-01T09:00:00Z',
                i2: '2026-12-24T09:00:00Z',
                i3: '2026-12-01T09:00:00Z',
              }[r.record.id as 'i1'],
              status_changed_at: r.record.id === 'i3' ? '2026-12-25T09:00:00Z' : undefined,
            },
          }
        : r,
    );
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: dated });
    await addFilter(wrapper, 'Time in status');
    expect(pickerOptions(wrapper, 'waiting')).toEqual([
      'More than 1 day',
      'More than 3 days',
      'More than 7 days',
      'More than 14 days',
      'More than 30 days',
    ]);
    await pick(wrapper, 'waiting', 'More than 7 days');
    expect(router.currentRoute.value.query).toEqual({ waiting: '7' });
    // Write copy has waited since 1 December; Pick font is new and Write tests just moved.
    expect(titles(wrapper)).toEqual(['Write copy']);
    expect(chip(wrapper, 'waiting').text()).toContain('More than 7 days');
    vi.useRealTimers();
    wrapper.unmount();
  });

  it('sorts within each group from the Display menu: by a field, descending, then manual', async () => {
    const sortable = records.map((r) =>
      r.kind === 'item'
        ? {
            ...r,
            record: { ...r.record, priority: { i1: 0, i2: 3, i3: 1 }[r.record.id as 'i1'] },
          }
        : r,
    );
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: sortable });
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    const menu = wrapper.get('.display-menu [role="menu"]');
    expect(
      menu
        .findAll('[role="group"]')
        .map((g) => [
          wrapper.get(`#${g.attributes('aria-labelledby')}`).text(),
          g.findAll('.mb-menu-button__label').map((l) => l.text()),
        ]),
    ).toEqual([
      ['Group by', ['By status', 'By assignee', 'By priority']],
      ['Order by', ['Manual order', 'ID', 'Title', 'Assignee', 'Priority', 'Status changed']],
      ['Direction', ['Ascending', 'Descending']],
      [
        'Show',
        ['Priority', 'ID', 'Status', 'Labels', 'Due', 'Estimate', 'Time in status', 'Assignee'],
      ],
    ]);
    await wrapper.get('.display-menu button').trigger('click');

    await display(wrapper, 'Priority');
    expect(router.currentRoute.value.query).toEqual({ sort: 'priority' });
    // Medium before no priority; the done group stays last.
    expect(titles(wrapper)).toEqual(['Pick font', 'Write copy', 'Write tests']);

    await display(wrapper, 'Descending');
    expect(router.currentRoute.value.query).toEqual({ sort: '-priority' });
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font', 'Write tests']);

    await display(wrapper, 'Manual order');
    expect(router.currentRoute.value.query).toEqual({});
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font', 'Write tests']);
    wrapper.unmount();
  });

  it('orders by when items entered their status, counting unmoved items from creation', async () => {
    const dated = records.map((r) =>
      r.kind === 'item'
        ? {
            ...r,
            record: {
              ...r.record,
              created_at: '2026-12-01T09:00:00Z',
              status_changed_at: { i1: '2026-12-05T09:00:00Z', i2: null, i3: null }[
                r.record.id as 'i1'
              ],
            },
          }
        : r,
    );
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: dated });
    await display(wrapper, 'Status changed');
    expect(router.currentRoute.value.query).toEqual({ sort: 'changed' });
    // Pick font has been in its status since it was created, so it comes first.
    expect(titles(wrapper)).toEqual(['Pick font', 'Write copy', 'Write tests']);
    await display(wrapper, 'Descending');
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font', 'Write tests']);
    wrapper.unmount();
  });

  it('groups by assignee or priority from the Display menu, and back by status', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    const headings = () => wrapper.findAll('.item-list h2 .group-name').map((h) => h.text());
    await display(wrapper, 'By priority');
    expect(router.currentRoute.value.query).toEqual({ group: 'priority' });
    expect(headings()).toContain('No priority');
    await display(wrapper, 'By assignee');
    expect(router.currentRoute.value.query).toEqual({ group: 'assignee' });
    expect(headings()).toContain('Unassigned');
    await display(wrapper, 'By status');
    expect(router.currentRoute.value.query).toEqual({});
    expect(headings()).not.toContain('Unassigned');
    wrapper.unmount();
  });

  it.each([
    ['title', ['Pick font', 'Write copy', 'Write tests']],
    ['-id', ['Pick font', 'Write copy', 'Write tests']],
    ['-status', ['Write copy', 'Pick font', 'Write tests']],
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
      .findAll('.item-list li.row')
      .map((row) => [row.get('a.title').text(), row.get('.assignee').text()]);
    expect(rows).toEqual([
      ['Write copy', 'Zoe'],
      ['Pick font', 'Unassigned'],
      ['Write tests', 'Ada bot'],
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
    await addFilter(wrapper, 'Label');
    expect(pickerOptions(wrapper, 'label')).toEqual(['Accessibility', 'Bug']);
    await pick(wrapper, 'label', 'Bug');
    expect(titles(wrapper)).toEqual(['Write copy']);
    expect(router.currentRoute.value.query).toEqual({ label: 'l1' });
    await pick(wrapper, 'label', 'Accessibility');
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    wrapper.unmount();

    const plain = await mountApp({ path: '/projects/WEB', records });
    expect(await filterFields(plain.wrapper)).not.toContain('Label');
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
    await addFilter(wrapper, 'Assignee');
    expect(
      chip(wrapper, 'assignee')
        .findAll('[role="group"]')
        .map((g) => wrapper.get(`#${g.attributes('aria-labelledby')}`).text()),
    ).toEqual(['People', 'Agents']);
    expect(pickerOptions(wrapper, 'assignee')).toEqual(['Unassigned', 'Adam', 'Zoe', 'Triage bot']);
    await pick(wrapper, 'assignee', 'Triage bot');
    expect(titles(wrapper)).toEqual(['Write tests']);
    expect(router.currentRoute.value.query).toEqual({ assignee: 'a2' });
    await pick(wrapper, 'assignee', 'Triage bot');
    await pick(wrapper, 'assignee', 'Unassigned');
    expect(titles(wrapper)).toEqual(['Pick font']);
    await pick(wrapper, 'assignee', 'Unassigned');
    await pick(wrapper, 'assignee', 'Adam');
    expect(wrapper.text()).toContain('No items match');
    wrapper.unmount();
  });
  it('clears every filter but keeps the sort, and moves focus to the Filter button', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB?q=write&status=s1&cycle=c1&sort=-title',
      records: withCycles,
    });
    expect(titles(wrapper)).toEqual(['Write copy']);
    await addFilter(wrapper, 'Clear filters');
    expect(router.currentRoute.value.query).toEqual({ sort: '-title' });
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font', 'Write tests']);
    expect(document.activeElement).toBe(wrapper.get('.filter-menu button').element);
    expect(wrapper.findAll('.view-bar button').map((b) => b.text())).not.toContain('Clear filters');
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Filters cleared. 3 items.',
      ),
    );
    wrapper.unmount();
  });
  it('clears the filters on Shift+F, and does nothing without any', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB?q=write&status=s1&sort=-title',
      records,
    });
    const shiftF = () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'F', shiftKey: true, bubbles: true, cancelable: true }),
      );
    shiftF();
    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ sort: '-title' }));
    expect(document.activeElement).toBe(wrapper.get('.filter-menu button').element);
    shiftF();
    await flush();
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('filters by priority, most urgent first and "no priority" last', async () => {
    const prioritised = records.map((r) =>
      r.kind === 'item'
        ? { ...r, record: { ...r.record, priority: { i1: 2, i2: 0, i3: 2 }[r.record.id] } }
        : r,
    );
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: prioritised });
    await addFilter(wrapper, 'Priority');
    expect(pickerOptions(wrapper, 'priority')).toEqual([
      'Urgent',
      'High',
      'Medium',
      'Low',
      'No priority',
    ]);
    await pick(wrapper, 'priority', 'High');
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(router.currentRoute.value.query).toEqual({ priority: '2' });
    await pick(wrapper, 'priority', 'High');
    await pick(wrapper, 'priority', 'No priority');
    expect(titles(wrapper)).toEqual(['Pick font']);
    wrapper.unmount();
  });

  it('removes one filter with its chip button, says so, and moves focus on', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB?status=s1&priority=0',
      records,
    });
    expect(chip(wrapper, 'status').get('.mb-picker__trigger').text().replace(/\s+/g, ' ')).toBe(
      'Status Status To do',
    );
    const remove = chip(wrapper, 'status').get('button[aria-label="Remove filter: Status"]');
    await remove.trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ priority: '0' });
    expect(document.activeElement).toBe(chip(wrapper, 'priority').get('button').element);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Filter removed: Status',
      ),
    );
    wrapper.unmount();
  });

  it('opens the Filter menu with F, but not while typing', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?q=w', records });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    await flush();
    expect(wrapper.find('.filter-menu [role="menu"]').exists()).toBe(true);
    await wrapper.get('.filter-menu [role="menu"]').trigger('keydown', { key: 'Escape' });
    wrapper
      .get('input[type="search"]')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    await flush();
    expect(wrapper.find('.filter-menu [role="menu"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('drops a filter that was added but given no value', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await addFilter(wrapper, 'Priority');
    expect(wrapper.find('.chip[data-field="priority"]').exists()).toBe(true);
    await chip(wrapper, 'priority').get('input').trigger('keydown', { key: 'Escape' });
    await flush();
    expect(wrapper.find('.chip[data-field="priority"]').exists()).toBe(false);
    wrapper.unmount();
  });
});

describe('custom field filters', () => {
  const OPTIONS = [
    { id: 'o-low', name: 'Low', color: 'gray' },
    { id: 'o-high', name: 'High', color: 'red' },
  ];
  const fieldRecord = (key: string, name: string, type: string, extra = {}) => ({
    kind: 'field',
    record: {
      id: `f-${key}`,
      project_id: null,
      key,
      name,
      type,
      options: [],
      position: 0,
      archived_at: null,
      version: 1,
      ...extra,
    },
  });
  const values: Record<string, Record<string, unknown>> = {
    i1: { severity: 'o-high', urgent: true },
    i2: { severity: 'o-low' },
    i3: {},
  };
  const withFields = [
    ...records.map((r) =>
      r.kind === 'item'
        ? { ...r, record: { ...r.record, custom_fields: { workspace: values[r.record.id] } } }
        : r,
    ),
    fieldRecord('severity', 'Severity', 'select', { options: OPTIONS }),
    fieldRecord('urgent', 'Urgent', 'checkbox', { position: 10 }),
    fieldRecord('notes', 'Notes', 'text', { position: 20 }),
    fieldRecord('other', 'Elsewhere', 'select', { project_id: 'p2', options: OPTIONS }),
  ];

  it('offers choice, person and checkbox fields that apply to the project', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: withFields });
    const fields = await filterFields(wrapper);
    expect(fields.slice(-2)).toEqual(['Severity', 'Urgent']);
    expect(fields).not.toContain('Notes');
    expect(fields).not.toContain('Elsewhere');
  });

  it('filters by an option or by no value, and keeps the filter in f.<key>', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records: withFields });
    await addFilter(wrapper, 'Severity');
    expect(pickerOptions(wrapper, 'field:severity')).toEqual(['Low', 'High', 'No Severity']);
    await pick(wrapper, 'field:severity', 'High');
    expect(titles(wrapper)).toEqual(['Write copy']);
    await pick(wrapper, 'field:severity', 'No Severity');
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(router.currentRoute.value.query).toEqual({ 'f.severity': 'o-high,none' });
    expect(chip(wrapper, 'field:severity').text()).toContain('High or No Severity');
  });

  it('filters by a checkbox, where no value counts as not ticked', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?f.urgent=false',
      records: withFields,
    });
    expect(titles(wrapper)).toEqual(['Pick font', 'Write tests']);
  });

  it('matches only items without a value for a field that no longer applies', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?f.gone=none',
      records: withFields,
    });
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font', 'Write tests']);
    const { wrapper: other } = await mountApp({
      path: '/projects/WEB?f.gone=o-high',
      records: withFields,
    });
    expect(titles(other)).toEqual([]);
  });
});
