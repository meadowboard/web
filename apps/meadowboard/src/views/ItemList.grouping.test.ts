import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { resetUndoForTests } from '../undo.ts';

const statuses = (
  [
    ['s1', 'status.todo', 'todo', 0],
    ['s2', 'status.in_progress', 'in_progress', 1],
  ] as const
).map(([id, name_key, category, position]) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key, name: null, category, position },
}));

const actor = (id: string, display_name: string) => ({
  kind: 'actor',
  record: { id, kind: 'human', display_name },
});

const item = (
  id: string,
  number: number,
  title: string,
  rank: string,
  fields: { priority?: number; assignee_actor_id?: string | null; status_id?: string },
) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id: 's1',
    rank,
    priority: 0,
    assignee_actor_id: null,
    version: 1,
    ...fields,
  },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...statuses,
  actor('a1', 'Zoë'),
  actor('a2', 'Ana'),
  item('i1', 1, 'Write copy', 'a1', { priority: 3, assignee_actor_id: 'a1' }),
  item('i2', 2, 'Pick font', 'a2', { priority: 1, status_id: 's2' }),
  item('i3', 3, 'Ship it', 'a3', { priority: 3, assignee_actor_id: 'a2' }),
  item('i4', 4, 'Fix nav', 'a4', { assignee_actor_id: 'a1' }),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const groups = (wrapper: Wrapper) =>
  wrapper.findAll('.item-list section').map((section) => ({
    name: section.get('h2 .group-name').text(),
    titles: section.findAll('a.title').map((a) => a.text()),
  }));
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('item list grouped by assignee or priority', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('groups by priority from Urgent to Low, then items without one', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?group=priority', records });
    expect(groups(wrapper)).toEqual([
      { name: 'Urgent', titles: ['Pick font'] },
      { name: 'Medium', titles: ['Write copy', 'Ship it'] },
      { name: 'No priority', titles: ['Fix nav'] },
    ]);
    wrapper.unmount();
  });

  it('groups by assignee by name, then unassigned items', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?group=assignee', records });
    expect(groups(wrapper)).toEqual([
      { name: 'Ana', titles: ['Ship it'] },
      { name: 'Zoë', titles: ['Write copy', 'Fix nav'] },
      { name: 'Unassigned', titles: ['Pick font'] },
    ]);
    wrapper.unmount();
  });

  it('groups by status by default and for an unknown grouping', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    expect(groups(wrapper).map((g) => g.name)).toEqual(['To do', 'In progress']);
    await router.push('/projects/WEB?group=label');
    await flush();
    expect(groups(wrapper).map((g) => g.name)).toEqual(['To do', 'In progress']);
    wrapper.unmount();
  });

  it('moves a row within its section, keeping its priority', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?group=priority', records });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Ship it')!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['moveItem', { item_id: 'i3', after_item_id: null }],
    ]);
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-3 to the top of Medium.'));
    wrapper.unmount();
  });

  it('moves a row past the edge of its section into the next, changing its priority, with Undo', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?group=priority', records });
    const link = () => wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Ship it')!;
    (link().element as HTMLElement).focus();
    await link().trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i3', fields: { priority: 0 } }],
      ['moveItem', { item_id: 'i3', after_item_id: null }],
    ]);
    expect(groups(wrapper).at(-1)).toEqual({ name: 'No priority', titles: ['Ship it', 'Fix nav'] });
    expect(document.activeElement?.textContent).toBe('Ship it');
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-3 to the top of No priority.'));

    await wrapper.findAll('.mb-toast-action').at(-1)!.trigger('click');
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i3', fields: { priority: 3 } }],
      ['moveItem', { item_id: 'i3', after_item_id: 'i1' }],
    ]);
    wrapper.unmount();
  });

  it("assigns a row moved into another person's section", async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?group=assignee', records });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Ship it')!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i3', assignee_actor_id: 'a1' }],
      ['moveItem', { item_id: 'i3', after_item_id: null }],
    ]);
    expect(groups(wrapper)[0]!.name).toBe('Zoë');
    wrapper.unmount();
  });
});

describe('item list grouped by a custom field', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  const OPTIONS = [
    { id: 'o-web', name: 'Web', color: 'blue' },
    { id: 'o-api', name: 'API', color: 'green' },
  ];
  const field = (key: string, name: string, type: string, extra = {}) => ({
    kind: 'field',
    record: {
      id: `f-${key}`,
      project_id: null,
      key,
      name,
      type,
      options: OPTIONS,
      position: 0,
      archived_at: null,
      version: 1,
      ...extra,
    },
  });
  const values: Record<string, Record<string, unknown>> = {
    i1: { area: 'o-api', tags: ['o-web', 'o-api'] },
    i2: { area: 'o-web' },
    i3: { area: 'o-api', tags: ['o-api'] },
    i4: {},
  };
  const withFields = [
    ...records.map((r) =>
      r.kind === 'item'
        ? { ...r, record: { ...r.record, custom_fields: { workspace: values[r.record.id] } } }
        : r,
    ),
    field('area', 'Area', 'select'),
    field('tags', 'Tags', 'multi_select', { position: 1 }),
    field('notes', 'Notes', 'text', { position: 2, options: [] }),
  ];

  it('groups by the options in their order, then items without a value', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?group=field:area',
      records: withFields,
    });
    expect(groups(wrapper)).toEqual([
      { name: 'Web', titles: ['Pick font'] },
      { name: 'API', titles: ['Write copy', 'Ship it'] },
      { name: 'No Area', titles: ['Fix nav'] },
    ]);
    wrapper.unmount();
  });

  it('lists an item with several choices under each', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?group=field:tags',
      records: withFields,
    });
    expect(groups(wrapper)).toEqual([
      { name: 'Web', titles: ['Write copy'] },
      { name: 'API', titles: ['Write copy', 'Ship it'] },
      { name: 'No Tags', titles: ['Pick font', 'Fix nav'] },
    ]);
    wrapper.unmount();
  });

  it('groups by status for a field that cannot group or does not exist', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB?group=field:notes',
      records: withFields,
    });
    expect(groups(wrapper).map((g) => g.name)).toEqual(['To do', 'In progress']);
    await router.push('/projects/WEB?group=field:missing');
    await flush();
    expect(groups(wrapper).map((g) => g.name)).toEqual(['To do', 'In progress']);
    wrapper.unmount();
  });

  it('sets the value of a row moved into another section, with Undo', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB?group=field:area',
      records: withFields,
    });
    const link = () =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Write copy')!;
    (link().element as HTMLElement).focus();
    await link().trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setCustomFieldValue', { item_id: 'i1', app: 'workspace', key: 'area', value: 'o-web' }],
      ['moveItem', { item_id: 'i1', after_item_id: 'i2' }],
    ]);
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-1 after WEB-2 in Web.'));

    await wrapper.findAll('.mb-toast-action').at(-1)!.trigger('click');
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['setCustomFieldValue', { item_id: 'i1', app: 'workspace', key: 'area', value: 'o-api' }],
      ['moveItem', { item_id: 'i1', after_item_id: null }],
    ]);
    wrapper.unmount();
  });

  it('swaps only the choice of the section a row leaves', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB?group=field:tags',
      records: withFields,
    });
    // "Write copy" is listed under Web and API; move the API one down into "No Tags".
    const apiSection = wrapper.findAll('.item-list section')[1]!;
    const link = apiSection.findAll('a.title').find((a) => a.text() === 'Ship it')!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations[0]!.args).toEqual({
      item_id: 'i3',
      app: 'workspace',
      key: 'tags',
      value: null,
    });
    const first = wrapper.findAll('.item-list section')[1]!.findAll('a.title')[0]!;
    (first.element as HTMLElement).focus();
    await first.trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(engine.pendingMutations.slice(-2).map((m) => m.args)).toEqual([
      { item_id: 'i1', app: 'workspace', key: 'tags', value: ['o-web'] },
      { item_id: 'i1', after_item_id: null },
    ]);
    wrapper.unmount();
  });

  it('offers choice fields in the Display menu', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: withFields });
    const display = wrapper.findAll('button').find((b) => b.text().includes('Display'))!;
    await display.trigger('click');
    await flush();
    const options = [...document.querySelectorAll('[role="menuitemradio"]')].map((o) =>
      o.textContent?.trim(),
    );
    expect(options).toContain('By Area');
    expect(options).toContain('By Tags');
    expect(options).not.toContain('By Notes');
    wrapper.unmount();
  });
});
