import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { filterFromQuery, orderFromQuery, queryFromFilter, sortFromOrder } from './saved-views.ts';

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
      ['i1', 1, 'Write copy', 's1', 'a1', 2],
      ['i2', 2, 'Pick font', 's1', 'a2', 1],
      ['i3', 3, 'Write tests', 's2', 'a3', 0],
    ] as const
  ).map(([id, number, title, status_id, rank, priority]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id, rank, priority, version: 1 },
  })),
];

const view = (id: string, fields: Record<string, unknown>) => ({
  kind: 'view',
  record: {
    id,
    name: 'Open work',
    scope: { kind: 'project', id: 'p1' },
    owner_actor_id: null,
    shared: true,
    layout: 'list',
    filter: { all: [{ field: 'status', op: 'in', value: ['s1'] }] },
    group_by: null,
    sub_group_by: null,
    order_by: { field: 'rank', direction: 'asc' },
    properties: ['key', 'status', 'priority', 'assignee'],
    version: 1,
    ...fields,
  },
});

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const titles = (wrapper: Wrapper) =>
  wrapper.findAll('.item-list a.title').map((link) => link.text());
const tabs = (wrapper: Wrapper) =>
  wrapper.findAll('nav.views a').map((a) => ({
    name: a.text(),
    current: a.attributes('aria-current') === 'page',
  }));

/** Opens the View menu and chooses an item. */
async function viewMenu(wrapper: Wrapper, label: string) {
  await wrapper.get('.view-menu button').trigger('click');
  await flush();
  const item = wrapper
    .findAll('.view-menu [role="menuitem"]')
    .find((i) => i.get('.mb-menu-button__label').text() === label);
  if (!item) throw new Error(`no view menu item ${label}`);
  await item.trigger('click');
  await flush();
}

describe('filters and views', () => {
  it('turns the bar into a filter and back', () => {
    const query = {
      status: 's2,s1',
      assignee: 'none,a1',
      priority: '1,0',
      label: 'l1',
      cycle: 'none',
    };
    const filter = filterFromQuery({ ...query, q: 'write' });
    expect(filter).toEqual({
      all: [
        { field: 'status', op: 'in', value: ['s2', 's1'] },
        { field: 'assignee', op: 'in', value: [null, 'a1'] },
        { field: 'priority', op: 'in', value: [1, 0] },
        { field: 'label', op: 'has_any', value: ['l1'] },
        { field: 'cycle', op: 'in', value: [null] },
      ],
    });
    expect(queryFromFilter(filter)).toEqual(query);
  });

  it('leaves filters the bar cannot show to the view', () => {
    expect(queryFromFilter({ any: [] })).toBeUndefined();
    expect(queryFromFilter({ all: [{ field: 'due_on', op: 'is_set' }] })).toBeUndefined();
    expect(queryFromFilter({ all: [{ field: 'assignee', op: 'in', value: ['@me'] }] })).toBe(
      undefined,
    );
    expect(queryFromFilter({ all: [{ field: 'label', op: 'has_all', value: ['l1'] }] })).toBe(
      undefined,
    );
  });

  it('keeps the orders a view can hold', () => {
    expect(orderFromQuery({ sort: '-due' })).toEqual({ field: 'due_on', direction: 'desc' });
    expect(orderFromQuery({ sort: 'title' })).toEqual({ field: 'rank', direction: 'asc' });
    expect(sortFromOrder({ field: 'priority', direction: 'asc' })).toBe('priority');
    expect(orderFromQuery({ sort: '-changed' })).toEqual({
      field: 'status_changed_at',
      direction: 'desc',
    });
    expect(sortFromOrder({ field: 'status_changed_at', direction: 'asc' })).toBe('changed');
    expect(sortFromOrder({ field: 'created_at', direction: 'asc' })).toBe('');
  });
});

describe('saved views', () => {
  it('saves the filtered list as a view and opens it', async () => {
    const { wrapper, router, engine } = await mountApp({
      path: '/projects/WEB?status=s2&q=write&sort=-priority',
      records,
    });
    await viewMenu(wrapper, 'Save as new view…');
    const dialog = wrapper.get('dialog[open]');
    await dialog.get('input:not([type="checkbox"])').setValue('Finished');
    await dialog.get('textarea').setValue('Done and named write');
    await dialog.get('input[type="checkbox"]').setValue(true);
    await dialog.get('form').trigger('submit');
    await flush();

    const [saved] = engine.list('view') as Record<string, unknown>[];
    expect(saved).toMatchObject({
      name: 'Finished',
      description: 'Done and named write',
      shared: true,
      layout: 'list',
      scope: { kind: 'project', id: 'p1' },
      filter: { all: [{ field: 'status', op: 'in', value: ['s2'] }] },
      order_by: { field: 'priority', direction: 'desc' },
    });
    expect(router.currentRoute.value.query).toEqual({
      status: 's2',
      sort: '-priority',
      view: saved!.id,
    });
    expect(tabs(wrapper).filter((tab) => tab.current)).toEqual([
      { name: 'Finished', current: true },
    ]);
  });

  it('opens a view from its tab, and saves or discards changes to it', async () => {
    const { wrapper, router, engine } = await mountApp({
      path: '/projects/WEB',
      records: [...records, view('v1', {})],
    });
    expect(tabs(wrapper).map((tab) => tab.name)).toEqual([
      'List',
      'Backlog',
      'Board',
      'Table',
      'Timeline',
      'Calendar',
      'Open work',
    ]);
    await wrapper.findAll('nav.views a').at(-1)!.trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ status: 's1', view: 'v1' });
    expect(titles(wrapper)).toEqual(['Write copy', 'Pick font']);
    expect(wrapper.find('.unsaved').exists()).toBe(false);

    await router.replace({ query: { status: 's1,s2', view: 'v1' } });
    await flush();
    expect(wrapper.get('.unsaved').text()).toBe('Unsaved');
    await viewMenu(wrapper, 'Discard changes');
    expect(router.currentRoute.value.query).toEqual({ status: 's1', view: 'v1' });

    await router.replace({ query: { status: 's2', view: 'v1' } });
    await flush();
    await viewMenu(wrapper, 'Save changes to this view');
    expect(engine.list('view')[0]).toMatchObject({
      filter: { all: [{ field: 'status', op: 'in', value: ['s2'] }] },
    });
    expect(wrapper.find('.unsaved').exists()).toBe(false);
  });

  it('opens a view filtered by time in status in the bar, unchanged', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB',
      records: [
        ...records,
        view('v1', {
          filter: { all: [{ field: 'status_changed_at', op: 'before', value: '@now-7d' }] },
        }),
      ],
    });
    await wrapper.findAll('nav.views a').at(-1)!.trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ waiting: '7', view: 'v1' });
    expect(wrapper.find('.chip[data-field="waiting"]').text()).toContain('More than 7 days');
    expect(wrapper.find('.unsaved').exists()).toBe(false);
  });

  it('describes a view, shows the description above its items, and clears it', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB?status=s1&view=v1',
      records: [...records, view('v1', {})],
    });
    expect(wrapper.find('.view-description').exists()).toBe(false);
    await viewMenu(wrapper, 'Edit view…');
    const field = () => wrapper.get('dialog[open] textarea');
    expect(wrapper.get(`label[for="${field().attributes('id')}"]`).text()).toBe('Description');
    await field().setValue('x'.repeat(501));
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(field().attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field().element);
    expect(engine.pendingMutations).toEqual([]);
    await field().setValue(' Everything still to do ');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { view_id: 'v1', fields: { description: 'Everything still to do' } },
    ]);
    expect(wrapper.get('.view-description').text()).toBe('Everything still to do');

    await viewMenu(wrapper, 'Edit view…');
    expect((field().element as HTMLTextAreaElement).value).toBe('Everything still to do');
    await field().setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.at(-1)!.args).toEqual({
      view_id: 'v1',
      fields: { description: '' },
    });
    expect(wrapper.find('.view-description').exists()).toBe(false);
  });

  it('applies a filter the bar cannot show', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?view=v2',
      records: [
        ...records,
        view('v2', { filter: { not: { field: 'priority', op: 'in', value: [1] } } }),
      ],
    });
    expect(titles(wrapper)).toEqual(['Write copy', 'Write tests']);
    expect(wrapper.text()).toContain(
      'This view also has conditions that only an app or agent can change.',
    );
  });

  it('applies a view filter on when items entered their status', async () => {
    const dated = records.map((r) =>
      r.kind === 'item'
        ? {
            ...r,
            record: {
              ...r.record,
              created_at: '2026-12-01T09:00:00Z',
              status_changed_at: r.record.id === 'i1' ? '2026-12-20T09:00:00Z' : null,
            },
          }
        : r,
    );
    const { wrapper } = await mountApp({
      path: '/projects/WEB?view=v2',
      records: [
        ...dated,
        view('v2', {
          filter: { field: 'status_changed_at', op: 'before', value: '2026-12-10T00:00:00Z' },
        }),
      ],
    });
    // Write copy entered its status on 20 December; the others count from 1 December.
    expect(titles(wrapper)).toEqual(['Pick font', 'Write tests']);
  });

  it('deletes the open view and keeps its filters', async () => {
    const { wrapper, router, engine } = await mountApp({
      path: '/projects/WEB?status=s1&view=v1',
      records: [...records, view('v1', {})],
    });
    await viewMenu(wrapper, 'Delete view…');
    const confirm = wrapper.findAll('dialog[open] button').find((b) => b.text() === 'Delete view')!;
    await confirm.trigger('click');
    await flush();
    expect(engine.list('view')).toEqual([]);
    expect(router.currentRoute.value.query).toEqual({ status: 's1' });
    expect(tabs(wrapper).map((tab) => tab.name)).not.toContain('Open work');
  });

  it('adds the open view to favourites, where the sidebar lists it', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?status=s1&view=v1',
      records: [...records, view('v1', {})],
    });
    const favorites = () =>
      wrapper.find('section[aria-labelledby$="-favorites"]').exists()
        ? wrapper.findAll('section[aria-labelledby$="-favorites"] a').map((a) => a.text())
        : [];
    expect(favorites()).toEqual([]);
    await viewMenu(wrapper, 'Add to favourites');
    expect(favorites()).toEqual(['Open work']);
    expect(wrapper.get('section[aria-labelledby$="-favorites"] a').attributes('href')).toBe(
      '/projects/WEB?status=s1&view=v1',
    );
    await viewMenu(wrapper, 'Remove from favourites');
    expect(favorites()).toEqual([]);
  });
});
