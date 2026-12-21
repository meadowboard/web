import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Zoe' } },
  {
    kind: 'label',
    record: { id: 'l1', project_id: 'p1', name: 'Copy', color: 'green' },
  },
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
      label_ids: ['l1'],
      due_on: '2020-01-10',
      estimate: 8,
      version: 1,
    },
  },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const card = (wrapper: Wrapper) => wrapper.get('li.card');

describe('board card properties', () => {
  it('shows the default properties, without due dates or estimates', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records });
    expect(card(wrapper).find('.id').text()).toBe('WEB-1');
    expect(card(wrapper).find('.priority').exists()).toBe(true);
    expect(card(wrapper).find('.assignee').exists()).toBe(true);
    expect(card(wrapper).text()).toContain('Copy');
    expect(card(wrapper).find('.due').exists()).toBe(false);
    expect(card(wrapper).find('.estimate').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows due dates, marking overdue ones, and estimates when asked', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?show=due_on,estimate',
      records,
    });
    expect(card(wrapper).get('.due').classes()).toContain('overdue');
    expect(card(wrapper).get('.due .mb-visually-hidden').text()).toBe('Overdue, due Jan 10, 2020');
    expect(card(wrapper).get('.estimate .mb-visually-hidden').text()).toBe('Estimate 8');
    expect(card(wrapper).find('.id').exists()).toBe(false);
    expect(card(wrapper).find('.assignee').exists()).toBe(false);
    expect(card(wrapper).text()).not.toContain('Copy');
    wrapper.unmount();
  });

  it('marks a card that repeats beside its due date', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?show=due_on',
      records: records.map((r) =>
        r.kind === 'item'
          ? {
              ...r,
              record: {
                ...r.record,
                recurrence: { frequency: 'monthly', interval: 1, anchor_on: '2020-01-10' },
              },
            }
          : r,
      ),
    });
    expect(card(wrapper).find('.due .repeats').exists()).toBe(true);
    expect(card(wrapper).get('.due .mb-visually-hidden').text()).toBe(
      'Overdue, due Jan 10, 2020, repeats',
    );
    wrapper.unmount();
  });

  it('turns card properties on and off from the Display menu', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/board', records });
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    const labels = wrapper
      .findAll('.display-menu [role="menuitemcheckbox"]')
      .map((i) => i.get('.mb-menu-button__label').text());
    expect(labels).toEqual(['Priority', 'ID', 'Labels', 'Due', 'Estimate', 'Assignee']);
    await wrapper
      .findAll('.display-menu [role="menuitemcheckbox"]')
      .find((i) => i.text().includes('Labels'))!
      .trigger('click');
    await flush();
    expect(router.currentRoute.value.query.show).toBe('priority,key,assignee');
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Cards no longer show Labels.',
      ),
    );
    wrapper.unmount();
  });
});

describe('custom fields on board cards', () => {
  const withFields = [
    ...records.map((r) =>
      r.kind === 'item'
        ? {
            ...r,
            record: { ...r.record, custom_fields: { workspace: { urgent: true, owner: 'a1' } } },
          }
        : r,
    ),
    ...(
      [
        ['urgent', 'Urgent', 'checkbox'],
        ['owner', 'Owner', 'actor'],
      ] as const
    ).map(([key, name, type], position) => ({
      kind: 'field',
      record: {
        id: `f-${key}`,
        project_id: null,
        key,
        name,
        type,
        options: [],
        position,
        archived_at: null,
        version: 1,
      },
    })),
  ];

  it('offers fields in the Display menu and shows them on cards', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board?show=key,field:owner,field:urgent',
      records: withFields,
    });
    const values = card(wrapper)
      .findAll('.field-value .mb-visually-hidden')
      .map((v) => v.text());
    expect(values).toEqual(['Owner: Zoe', 'Urgent: Yes']);
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    const labels = wrapper
      .findAll('.display-menu [role="menuitemcheckbox"]')
      .map((i) => i.get('.mb-menu-button__label').text());
    expect(labels.slice(-2)).toEqual(['Urgent', 'Owner']);
    wrapper.unmount();
  });
});
