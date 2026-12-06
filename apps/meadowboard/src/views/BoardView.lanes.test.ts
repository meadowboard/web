import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const item = (
  id: string,
  number: number,
  title: string,
  status_id: string,
  rank: string,
  priority: number,
  assignee_actor_id: string | null,
) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id,
    rank,
    priority,
    assignee_actor_id,
    version: 1,
  },
});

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
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Zoe' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Adam' } },
  item('i1', 1, 'Write copy', 's1', 'a1', 3, 'a1'),
  item('i2', 2, 'Pick font', 's1', 'a2', 1, 'a2'),
  item('i3', 3, 'Buy domain', 's2', 'a3', 0, null),
  item('i4', 4, 'Fix logo', 's1', 'a4', 1, 'a1'),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const lanesOf = (wrapper: Wrapper) =>
  wrapper.findAll('section.lane').map((lane) => ({
    heading: lane.get('h2').text().replace(/\s+/g, ' '),
    columns: lane.findAll('section.column').map((column) => ({
      heading: column.get('h3').text().replace(/\s+/g, ' '),
      cards: column.findAll('h4').map((h) => h.text()),
    })),
  }));

describe('board swimlanes', () => {
  it('splits the board by assignee, people by name and unassigned last', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board?lanes=assignee', records });
    expect(lanesOf(wrapper)).toEqual([
      {
        heading: 'Adam 1 item',
        columns: [
          { heading: 'To do 1 item', cards: ['Pick font'] },
          { heading: 'Done No items', cards: [] },
        ],
      },
      {
        heading: 'Zoe 2 items',
        columns: [
          { heading: 'To do 2 items', cards: ['Write copy', 'Fix logo'] },
          { heading: 'Done No items', cards: [] },
        ],
      },
      {
        heading: 'Unassigned 1 item',
        columns: [
          { heading: 'To do No items', cards: [] },
          { heading: 'Done 1 item', cards: ['Buy domain'] },
        ],
      },
    ]);
    wrapper.unmount();
  });

  it('splits the board by priority, from urgent to none', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board?lanes=priority', records });
    expect(lanesOf(wrapper).map((lane) => lane.heading)).toEqual([
      'Urgent 2 items',
      'Medium 1 item',
      'No priority 1 item',
    ]);
    wrapper.unmount();
  });

  it('chooses swimlanes from the Display menu and drops them again', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/board', records });
    expect(wrapper.find('section.lane').exists()).toBe(false);
    const choose = async (label: string) => {
      await wrapper.get('.display-menu [aria-haspopup="menu"]').trigger('click');
      await flush();
      await wrapper
        .findAll('[role="menuitemradio"]')
        .find((o) => o.text() === label)!
        .trigger('click');
      await flush();
    };
    await choose('By assignee');
    expect(router.currentRoute.value.query.lanes).toBe('assignee');
    expect(wrapper.findAll('section.lane')).toHaveLength(3);
    await choose('No swimlanes');
    expect(router.currentRoute.value.query.lanes).toBeUndefined();
    expect(wrapper.find('section.lane').exists()).toBe(false);
    wrapper.unmount();
  });

  it('reorders a card within its swimlane only', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/board?lanes=assignee',
      records,
    });
    const card = wrapper.get('[data-item-id="i4"]');
    await card.get('[aria-haspopup="menu"]').trigger('click');
    await flush();
    const options = card.findAll('[role="menuitem"]');
    expect(options.map((o) => o.text())).toEqual(['Up one place', 'To Done']);
    await options[0]!.trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'moveItem',
      args: { item_id: 'i4', after_item_id: null },
    });
    expect(lanesOf(wrapper)[1]!.columns[0]!.cards).toEqual(['Fix logo', 'Write copy']);
    wrapper.unmount();
  });
});

describe('board swimlanes by a custom field', () => {
  const values: Record<string, Record<string, unknown>> = {
    i1: { tags: ['o-web', 'o-api'] },
    i2: { tags: ['o-api'] },
    i3: {},
    i4: { tags: ['o-web'] },
  };
  const withFields = [
    ...records.map((r) =>
      r.kind === 'item'
        ? { ...r, record: { ...r.record, custom_fields: { workspace: values[r.record.id] } } }
        : r,
    ),
    {
      kind: 'field',
      record: {
        id: 'f-tags',
        project_id: null,
        key: 'tags',
        name: 'Tags',
        type: 'multi_select',
        options: [
          { id: 'o-web', name: 'Web', color: 'blue' },
          { id: 'o-api', name: 'API', color: 'green' },
        ],
        position: 0,
        archived_at: null,
        version: 1,
      },
    },
  ];

  it('puts a card with several choices in the lane of each', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?lanes=field:tags',
      records: withFields,
    });
    expect(lanesOf(wrapper).map((lane) => [lane.heading, lane.columns[0]!.cards])).toEqual([
      ['Web 2 items', ['Write copy', 'Fix logo']],
      ['API 2 items', ['Write copy', 'Pick font']],
      ['No Tags 1 item', []],
    ]);
    wrapper.unmount();
  });

  it('chooses a field from the Display menu', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB/board',
      records: withFields,
    });
    await wrapper.get('.display-menu [aria-haspopup="menu"]').trigger('click');
    await flush();
    await wrapper
      .findAll('[role="menuitemradio"]')
      .find((o) => o.text() === 'By Tags')!
      .trigger('click');
    await flush();
    expect(router.currentRoute.value.query.lanes).toBe('field:tags');
    expect(wrapper.findAll('section.lane')).toHaveLength(3);
    wrapper.unmount();
  });
});
