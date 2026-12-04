import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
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
  {
    kind: 'status',
    record: {
      id: 's2',
      project_id: 'p1',
      name_key: null,
      name: 'Shipped',
      category: 'done',
      position: 1,
    },
  },
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Alex' } },
  { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Copy', color: 'green' } },
  {
    kind: 'cycle',
    record: {
      id: 'c1',
      project_id: 'p1',
      name: 'Week 49',
      starts_on: '2026-11-30',
      ends_on: '2026-12-06',
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Write copy',
      status_id: 's1',
      rank: 'b',
      priority: 2,
      assignee_actor_id: 'a1',
      label_ids: ['l1'],
      cycle_id: 'c1',
      start_on: '2026-12-01',
      due_on: '2026-12-04',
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
      status_id: 's2',
      rank: 'a',
      version: 1,
    },
  },
];

const rowTitles = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('tbody tr').map((row) => row.get('th').text());

describe('TableView', () => {
  it('shows one row per item with its properties, in manual order', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/table', records });
    expect(wrapper.get('caption').text()).toBe('Items of Website, 2 rows');
    expect(wrapper.findAll('thead th').map((th) => th.text())).toEqual([
      'ID',
      'Title',
      'Status',
      'Priority',
      'Assignee',
      'Labels',
      'Cycle',
      'Release',
      'Start',
      'Due',
      'Estimate',
      'Updated',
    ]);
    expect(rowTitles(wrapper)).toEqual(['Ship it', 'Write copy']);
    const cells = wrapper
      .findAll('tbody tr')[1]!
      .findAll('td')
      .map((td) => td.text());
    expect(cells).toEqual([
      'WEB-1',
      'To do',
      'High',
      'Alex',
      'Copy',
      'Week 49',
      '',
      'Dec 1, 2026',
      'Dec 4, 2026',
      '3',
      '',
    ]);
    wrapper.unmount();
  });

  it('sorts by a column heading: ascending, descending, then manual order', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/table', records });
    const header = () => wrapper.findAll('thead th')[1]!;
    await header().get('button').trigger('click');
    await flush();
    expect(router.currentRoute.value.query.sort).toBe('title');
    expect(header().attributes('aria-sort')).toBe('ascending');
    expect(rowTitles(wrapper)).toEqual(['Ship it', 'Write copy']);
    await header().get('button').trigger('click');
    await flush();
    expect(header().attributes('aria-sort')).toBe('descending');
    expect(rowTitles(wrapper)).toEqual(['Write copy', 'Ship it']);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Sorted by Title, descending.',
      ),
    );
    await header().get('button').trigger('click');
    await flush();
    expect(header().attributes('aria-sort')).toBeUndefined();
    expect(router.currentRoute.value.query.sort).toBeUndefined();
    wrapper.unmount();
  });

  it('filters rows from the URL, status included', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/table?status=s2', records });
    expect(rowTitles(wrapper)).toEqual(['Ship it']);
    wrapper.unmount();
  });

  it('links to the table from the project views', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const link = wrapper.findAll('nav a').find((a) => a.text() === 'Table');
    expect(link?.attributes('href')).toBe('/projects/WEB/table');
    wrapper.unmount();
  });
});
