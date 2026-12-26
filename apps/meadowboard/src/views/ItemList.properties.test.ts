import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  {
    kind: 'status',
    record: { id: 's2', project_id: 'p1', name_key: 'status.done', category: 'done', position: 1 },
  },
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Alex' } },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Write copy',
      status_id: 's1',
      rank: 'a',
      priority: 2,
      assignee_actor_id: 'a1',
      due_on: '2020-01-10',
      estimate: 3,
      version: 1,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i2',
      project_id: 'p1',
      number: 2,
      title: 'Ship it',
      status_id: 's1',
      rank: 'b',
      due_on: '2999-01-10',
      version: 1,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i3',
      project_id: 'p1',
      number: 3,
      title: 'Old work',
      status_id: 's2',
      rank: 'c',
      due_on: '2020-01-10',
      version: 1,
    },
  },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const row = (wrapper: Wrapper, title: string) =>
  wrapper.findAll('li.row').find((r) => r.get('a.title').text() === title)!;

describe('item list row properties', () => {
  it('shows the default properties, without due dates or estimates', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const copy = row(wrapper, 'Write copy');
    expect(copy.find('.reference').text()).toBe('WEB-1');
    expect(copy.find('.slot.priority').exists()).toBe(true);
    expect(copy.find('.slot.assignee').exists()).toBe(true);
    expect(copy.find('.due').exists()).toBe(false);
    expect(copy.find('.estimate').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows for how long an item has been in its status, when asked', async () => {
    const since = new Date(Date.now() - 2 * 86_400_000 - 60_000).toISOString();
    const { wrapper } = await mountApp({
      path: '/projects/WEB?show=key,status_changed_at',
      records: records.map((r) =>
        r.kind === 'item' && r.record.id === 'i1'
          ? { ...r, record: { ...r.record, status_changed_at: since } }
          : r,
      ),
    });
    const copy = row(wrapper, 'Write copy');
    expect(copy.get('.age [aria-hidden="true"]').text()).toBe('2d');
    expect(copy.get('.age .mb-visually-hidden').text()).toBe('2 days in To do');
    wrapper.unmount();
  });

  it('shows estimates on the project scale, such as t-shirt sizes', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?show=estimate',
      records: records.map((r) =>
        r.kind === 'project' ? { ...r, record: { ...r.record, estimate_scale: 'tshirt' } } : r,
      ),
    });
    const copy = row(wrapper, 'Write copy');
    expect(copy.get('.estimate [aria-hidden="true"]').text()).toBe('M');
    expect(copy.get('.estimate .mb-visually-hidden').text()).toBe('Estimate M');
    wrapper.unmount();
  });

  it('shows due dates, marking open overdue items, and estimates when asked', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?show=key,due_on,estimate',
      records,
    });
    const copy = row(wrapper, 'Write copy');
    expect(copy.get('.due').classes()).toContain('overdue');
    expect(copy.get('.due .mb-visually-hidden').text()).toBe('Overdue, due Jan 10, 2020');
    expect(copy.get('.estimate .mb-visually-hidden').text()).toBe('Estimate 3');
    expect(copy.find('.slot.priority').exists()).toBe(false);
    expect(copy.find('.slot.assignee').exists()).toBe(false);
    const ship = row(wrapper, 'Ship it');
    expect(ship.get('.due').classes()).not.toContain('overdue');
    expect(ship.get('.due .mb-visually-hidden').text()).toBe('Due Jan 10, 2999');
    expect(ship.find('.estimate').exists()).toBe(false);
    wrapper.unmount();
  });

  it('marks items that repeat beside their due date', async () => {
    const weekly = { frequency: 'weekly', interval: 1, anchor_on: '2020-01-10' };
    const { wrapper } = await mountApp({
      path: '/projects/WEB?show=key,due_on',
      records: records.map((r) =>
        r.record.id === 'i1' || r.record.id === 'i2'
          ? { ...r, record: { ...r.record, recurrence: { ...weekly, anchor_on: r.record.due_on } } }
          : r,
      ),
    });
    const copy = row(wrapper, 'Write copy');
    expect(copy.find('.due .repeats').exists()).toBe(true);
    expect(copy.get('.due .mb-visually-hidden').text()).toBe('Overdue, due Jan 10, 2020, repeats');
    expect(row(wrapper, 'Ship it').get('.due .mb-visually-hidden').text()).toBe(
      'Due Jan 10, 2999, repeats',
    );
    expect(row(wrapper, 'Old work').find('.due .repeats').exists()).toBe(false);
    wrapper.unmount();
  });

  it('turns properties on and off from the Display menu, keeping at least one', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB?show=key', records });
    const toggle = async (label: string) => {
      await wrapper.get('.display-menu button').trigger('click');
      await flush();
      const item = wrapper
        .findAll('.display-menu [role="menuitemcheckbox"]')
        .find((i) => i.get('.mb-menu-button__label').text() === label)!;
      await item.trigger('click');
      await flush();
      return item;
    };
    await toggle('Due');
    expect(router.currentRoute.value.query.show).toBe('key,due_on');
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Rows now show Due.',
      ),
    );
    await toggle('ID');
    expect(router.currentRoute.value.query.show).toBe('due_on');
    // The last one shown can't be hidden.
    await toggle('Due');
    expect(router.currentRoute.value.query.show).toBe('due_on');
    wrapper.unmount();
  });
});

describe('custom fields on list rows', () => {
  const withFields = [
    ...records.map((r) =>
      r.kind === 'item' && r.record.id === 'i1'
        ? { ...r, record: { ...r.record, custom_fields: { workspace: { area: 'o-web' } } } }
        : r,
    ),
    {
      kind: 'field',
      record: {
        id: 'f-area',
        project_id: null,
        key: 'area',
        name: 'Area',
        type: 'select',
        options: [{ id: 'o-web', name: 'Web', color: 'blue' }],
        position: 0,
        archived_at: null,
        version: 1,
      },
    },
  ];

  it('shows a field chosen in the Display menu, named for screen readers', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB?show=key',
      records: withFields,
    });
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    await wrapper
      .findAll('.display-menu [role="menuitemcheckbox"]')
      .find((i) => i.get('.mb-menu-button__label').text() === 'Area')!
      .trigger('click');
    await flush();
    expect(router.currentRoute.value.query.show).toBe('key,field:area');
    const value = row(wrapper, 'Write copy').get('.field-value');
    expect(value.get('.mb-visually-hidden').text()).toBe('Area: Web');
    expect(value.get('.shown').text()).toBe('Web');
    expect(row(wrapper, 'Ship it').find('.field-value').exists()).toBe(false);
    wrapper.unmount();
  });

  it('ignores a field that does not apply to the project', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB?show=key,field:other',
      records: withFields,
    });
    expect(wrapper.find('.field-value').exists()).toBe(false);
    wrapper.unmount();
  });
});
