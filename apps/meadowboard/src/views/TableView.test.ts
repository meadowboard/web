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
    expect(wrapper.findAll('thead th:not(.col-select)').map((th) => th.text())).toEqual([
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
      'Status changed',
    ]);
    expect(rowTitles(wrapper)).toEqual(['Ship it', 'Write copy']);
    const cells = wrapper
      .findAll('tbody tr')[1]!
      .findAll('td:not(.col-select)')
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
      '',
    ]);
    wrapper.unmount();
  });

  it('sorts by a column heading: ascending, descending, then manual order', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/table', records });
    const header = () => wrapper.findAll('thead th:not(.col-select)')[1]!;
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

  it('hides and shows columns from the Display menu, keeping at least one', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/table', records });
    const headings = () => wrapper.findAll('thead th:not(.col-select)').map((th) => th.text());
    const toggle = async (label: string) => {
      await wrapper.get('.display-menu button').trigger('click');
      await flush();
      await wrapper
        .findAll('.display-menu [role="menuitemcheckbox"]')
        .find((i) => i.get('.mb-menu-button__label').text() === label)!
        .trigger('click');
      await flush();
    };
    await toggle('Labels');
    await toggle('Updated');
    expect(router.currentRoute.value.query.hide).toBe('labels,updated_at');
    expect(headings()).not.toContain('Labels');
    expect(headings()).not.toContain('Updated');
    // Each row has the same cells as the header.
    expect(wrapper.findAll('tbody tr')[1]!.findAll('td:not(.col-select), th')).toHaveLength(
      headings().length,
    );
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Hiding the Updated column.',
      ),
    );
    await toggle('Labels');
    expect(router.currentRoute.value.query.hide).toBe('updated_at');
    expect(headings()).toContain('Labels');
    wrapper.unmount();
  });

  it('downloads the rows and columns shown as CSV from the Display menu', async () => {
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:table';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const { wrapper } = await mountApp({
      path: '/projects/WEB/table?hide=release,updated_at,start_on,status_changed_at',
      records: records.map((r) =>
        r.record.id === 'i2' ? { ...r, record: { ...r.record, title: '=cmd|calc' } } : r,
      ),
    });
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    await wrapper
      .findAll('.display-menu [role="menuitem"]')
      .find((i) => i.text() === 'Download as CSV')!
      .trigger('click');
    await flush();
    expect(downloaded).toBe('WEB.csv');
    expect(await blob!.text()).toBe(
      '\uFEFF' +
        [
          'ID,Title,Status,Priority,Assignee,Labels,Cycle,Due,Estimate',
          "WEB-2,'=cmd|calc,Shipped,No priority,,,,,",
          'WEB-1,Write copy,To do,High,Alex,Copy,Week 49,2026-12-04,3',
        ].join('\r\n') +
        '\r\n',
    );
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Downloaded 2 items as CSV.',
      ),
    );
    vi.restoreAllMocks();
    wrapper.unmount();
  });

  it('keeps the last shown column and the title', async () => {
    const hideAllBut =
      'key,status,priority,assignee,labels,cycle,release,start_on,due_on,updated_at,status_changed_at';
    const { wrapper } = await mountApp({
      path: `/projects/WEB/table?hide=${hideAllBut}`,
      records,
    });
    expect(wrapper.findAll('thead th:not(.col-select)').map((th) => th.text())).toEqual([
      'Title',
      'Estimate',
    ]);
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    const estimate = wrapper
      .findAll('.display-menu [role="menuitemcheckbox"]')
      .find((i) => i.get('.mb-menu-button__label').text() === 'Estimate')!;
    expect(estimate.attributes('aria-checked')).toBe('true');
    expect(estimate.attributes('aria-disabled') ?? estimate.attributes('disabled')).toBeDefined();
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

describe('custom field columns', () => {
  const withFields = [
    ...records.map((r) =>
      r.kind === 'item' && r.record.id === 'i2'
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

  it('adds a field column from the Display menu, after the built-in ones', async () => {
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB/table',
      records: withFields,
    });
    await wrapper.get('.display-menu button').trigger('click');
    await flush();
    await wrapper
      .findAll('.display-menu [role="menuitemcheckbox"]')
      .find((i) => i.get('.mb-menu-button__label').text() === 'Area')!
      .trigger('click');
    await flush();
    expect(router.currentRoute.value.query.show).toBe('field:area');
    const headings = wrapper.findAll('thead th:not(.col-select)').map((th) => th.text());
    expect(headings.at(-1)).toBe('Area');
    const shipIt = wrapper.findAll('tbody tr').find((r) => r.get('th').text() === 'Ship it')!;
    expect(shipIt.findAll('td:not(.col-select), th')).toHaveLength(headings.length);
    expect(shipIt.findAll('td').at(-1)!.text()).toBe('Web');
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Showing the Area column.',
      ),
    );
    wrapper.unmount();
  });
});
