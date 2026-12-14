import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const item = (id: string, number: number, title: string, parent: string | null, rank: string) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id: 's1',
    rank,
    parent_item_id: parent,
    version: 2,
  },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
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
  item('i1', 1, 'Launch', null, 'a'),
  item('i2', 2, 'Write copy', 'i1', 'c'),
  item('i3', 3, 'Pick font', 'i1', 'b'),
  item('i4', 4, 'Headline', 'i2', 'd'),
  item('i5', 5, 'Unrelated', null, 'e'),
  {
    kind: 'item',
    record: {
      id: 'x1',
      project_id: 'p2',
      number: 9,
      title: 'Elsewhere',
      status_id: 'z',
      rank: 'a',
      version: 1,
    },
  },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const open = (itemId: string, archived = false) =>
  mountApp({
    path: `/projects/WEB/items/${itemId}`,
    records: records.map((r) =>
      archived && r.kind === 'project' && r.record.id === 'p1'
        ? { ...r, record: { ...r.record, archived_at: '2026-01-01T00:00:00Z' } }
        : r,
    ),
  });
const section = (wrapper: Wrapper) => wrapper.get('section.hierarchy');
const text = (el: { text(): string }) => el.text().replace(/\s+/g, ' ').trim();

async function setParent(wrapper: Wrapper, value: string) {
  const start = section(wrapper).find('[data-parent-start]');
  if (start.exists()) {
    await start.trigger('click');
    await flush();
  }
  await section(wrapper).get('form input').setValue(value);
  await section(wrapper).get('form').trigger('submit');
  await flush();
}

describe('ItemHierarchy', () => {
  it('lists sub-items by rank with their status', async () => {
    const { wrapper } = await open('i1');
    expect(section(wrapper).findAll('li').map(text)).toEqual([
      'WEB-3 Pick font To do',
      'WEB-2 Write copy To do',
    ]);
    wrapper.unmount();
  });

  it('shows the parent with a link and removes it', async () => {
    const { wrapper, engine } = await open('i2');
    const row = section(wrapper).get('.row');
    expect(row.get('a').text()).toBe('Launch');
    expect(row.get('a').attributes('href')).toBe('/projects/WEB/items/i1');
    expect(section(wrapper).findAll('li').map(text)).toEqual(['WEB-4 Headline To do']);
    await row.get('button').trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      [
        'updateItemFields',
        { item_id: 'i2', fields: { parent_item_id: null } },
        { item_version: 2 },
      ],
    ]);
    // The form stays folded; focus moves to the button that opens it.
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(document.activeElement).toBe(section(wrapper).get('[data-parent-start]').element);
    wrapper.unmount();
  });

  it('keeps the parent form folded behind Set parent, and Cancel folds it again', async () => {
    const { wrapper } = await open('i5');
    expect(section(wrapper).find('form').exists()).toBe(false);
    // With no parent and no sub-items the section is just its two buttons, and no region.
    expect(section(wrapper).classes()).toContain('compact');
    expect(section(wrapper).attributes('aria-labelledby')).toBeUndefined();
    expect(
      section(wrapper)
        .findAll('button')
        .map((b) => b.text()),
    ).toEqual(['Set parent', 'New sub-item']);
    await section(wrapper).get('[data-parent-start]').trigger('click');
    await flush();
    expect(document.activeElement).toBe(section(wrapper).get('form input').element);
    const cancel = section(wrapper)
      .findAll('form button')
      .find((b) => b.text() === 'Cancel')!;
    await cancel.trigger('click');
    await flush();
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(document.activeElement).toBe(section(wrapper).get('[data-parent-start]').element);
    wrapper.unmount();
  });

  it('sets a parent by reference, ignoring case, and focuses its Remove button', async () => {
    const { wrapper, engine } = await open('i5');
    await setParent(wrapper, ' web-1 ');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i5', fields: { parent_item_id: 'i1' } }],
    ]);
    expect(section(wrapper).get('.row a').text()).toBe('Launch');
    expect(document.activeElement).toBe(section(wrapper).get('[data-parent-remove]').element);
    wrapper.unmount();
  });

  it.each([
    ['', 'Enter an item, such as WEB-12.'],
    ['API-9', 'There is no item API-9 in Website.'],
    ['WEB-77', 'There is no item WEB-77 in Website.'],
    ['WEB-1', "An item can't be its own parent or sit under one of its sub-items."],
    ['WEB-4', "An item can't be its own parent or sit under one of its sub-items."],
  ])('refuses %j as the parent of WEB-1', async (value, error) => {
    const { wrapper, engine } = await open('i1');
    await setParent(wrapper, value);
    expect(section(wrapper).text()).toContain(error);
    expect(document.activeElement).toBe(section(wrapper).get('form input').element);
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('offers no changes in an archived project', async () => {
    const { wrapper } = await open('i5', true);
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(section(wrapper).findAll('button')).toHaveLength(0);
    expect(section(wrapper).text()).toContain('No parent item.');
    wrapper.unmount();
  });

  it("creates a sub-item from the item page, in the parent's cycle", async () => {
    const withCycle = [
      ...records.map((r) =>
        r.record.id === 'i1' ? { ...r, record: { ...r.record, cycle_id: 'c1' } } : r,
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
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: withCycle,
    });
    const button = wrapper
      .get('section.hierarchy')
      .findAll('button')
      .find((b) => b.text() === 'New sub-item')!;
    await button.trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('New sub-item of Launch');
    expect((dialog.get('select[id$="-cycle"]').element as HTMLSelectElement).value).toBe('c1');
    await dialog.get('input').setValue('Book the venue');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'createItem',
      args: { project_id: 'p1', title: 'Book the venue', parent_item_id: 'i1', cycle_id: 'c1' },
    });
    expect(
      wrapper
        .get('section.hierarchy')
        .findAll('ul.list li')
        .map((li) => li.text().replace(/\s+/g, ' ')),
    ).toContain('Book the venue To do');
    wrapper.unmount();
  });

  it('offers no new sub-item in an archived project', async () => {
    const archived = records.map((r) =>
      r.kind === 'project'
        ? { ...r, record: { ...r.record, archived_at: '2026-12-01T00:00:00Z' } }
        : r,
    );
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records: archived });
    expect(
      wrapper
        .get('section.hierarchy')
        .findAll('button')
        .some((b) => b.text() === 'New sub-item'),
    ).toBe(false);
    wrapper.unmount();
  });

  it('sums up how many sub-items are done', async () => {
    const withDone = [
      ...records.map((r) =>
        r.record.id === 'i3' ? { ...r, record: { ...r.record, status_id: 's2' } } : r,
      ),
      {
        kind: 'status',
        record: {
          id: 's2',
          project_id: 'p1',
          name_key: 'status.done',
          name: null,
          category: 'done',
          position: 1,
        },
      },
    ];
    const parent = await mountApp({ path: '/projects/WEB/items/i1', records: withDone });
    expect(parent.wrapper.get('section.hierarchy .summary').text()).toBe('1 of 2 done');
    expect(parent.wrapper.get('section.hierarchy progress').attributes()).toMatchObject({
      value: '1',
      max: '2',
      'aria-hidden': 'true',
    });
    parent.wrapper.unmount();
    const leaf = await mountApp({ path: '/projects/WEB/items/i5', records: withDone });
    expect(leaf.wrapper.find('section.hierarchy .summary').exists()).toBe(false);
    leaf.wrapper.unmount();
  });
});
