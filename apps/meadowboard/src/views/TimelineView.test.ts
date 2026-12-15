import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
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
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Write copy',
      status_id: 's1',
      rank: 'a',
      start_on: '2026-12-02',
      due_on: '2026-12-04',
      version: 1,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i2',
      project_id: 'p1',
      number: 2,
      title: 'Ship',
      status_id: 's1',
      rank: 'b',
      due_on: '2027-03-01',
      version: 1,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i3',
      project_id: 'p1',
      number: 3,
      title: 'Someday',
      status_id: 's1',
      rank: 'c',
      version: 1,
    },
  },
];

describe('TimelineView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('places items in the six weeks from the week before this one', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/timeline', records });
    // en: weeks start on Sunday, so the window is Sunday 22 November to Saturday 2 January.
    expect(wrapper.get('h2.range').text().replace(/\s/gu, ' ')).toBe('Nov 22, 2026 – Jan 2, 2027');
    const rows = wrapper.findAll('[data-item-id]');
    expect(rows.map((row) => row.attributes('data-item-id'))).toEqual(['i1']);
    expect(rows[0]!.text()).toContain('To do, Dec 2, 2026 to Dec 4, 2026');
    expect(rows[0]!.get('.bar').attributes('style')).toContain('grid-column: 11 / span 3');
    expect(wrapper.text()).toContain('1 more scheduled item is outside these weeks.');
    expect(wrapper.text()).toContain('Not scheduled (1)');
    wrapper.unmount();
  });

  it('moves the window with Later and back with Today, keeping it in the URL', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/timeline', records });
    const button = (name: string) =>
      wrapper.findAll('button').find((b) => (b.attributes('aria-label') ?? b.text()) === name)!;
    for (let i = 0; i < 6; i++) {
      await button('Later').trigger('click');
      await flush();
    }
    expect(router.currentRoute.value.query.from).toBe('2027-02-14');
    expect(wrapper.findAll('[data-item-id]').map((row) => row.attributes('data-item-id'))).toEqual([
      'i2',
    ]);
    expect(wrapper.get('[data-item-id="i2"] .bar').classes()).toContain('bar--due');
    await button('Today').trigger('click');
    await flush();
    expect(router.currentRoute.value.query.from).toBeUndefined();
    wrapper.unmount();
  });

  it('shows top-level items with a due day from every open project on the Roadmap', async () => {
    const more = [
      { kind: 'project', record: { id: 'p2', key: 'API', name: 'API gateway', archived_at: null } },
      {
        kind: 'project',
        record: { id: 'p3', key: 'OLD', name: 'Old site', archived_at: '2026-01-01T00:00:00Z' },
      },
      ...(
        [
          // A sub-item and an item that only starts are left out; so is an archived project.
          ['i4', 'p2', 'Rate limits', '2026-12-10', null],
          ['i5', 'p2', 'Limit docs', '2026-12-11', 'i4'],
          ['i6', 'p3', 'Retire', '2026-12-12', null],
        ] as const
      ).map(([id, project_id, title, due_on, parent_item_id]) => ({
        kind: 'item',
        record: {
          id,
          project_id,
          number: 1,
          title,
          status_id: 's1',
          rank: 'a',
          due_on,
          parent_item_id,
          version: 1,
        },
      })),
      {
        kind: 'item',
        record: {
          id: 'i7',
          project_id: 'p2',
          number: 3,
          title: 'Starts only',
          status_id: 's1',
          rank: 'b',
          start_on: '2026-12-01',
          version: 1,
        },
      },
    ];
    const { wrapper } = await mountApp({ path: '/roadmap', records: [...records, ...more] });
    expect(wrapper.get('h1').text()).toBe('Roadmap');
    expect(wrapper.findAll('h3.group-title').map((h) => h.text())).toEqual([
      'API gateway',
      'Website',
    ]);
    expect(wrapper.findAll('[data-item-id]').map((row) => row.attributes('data-item-id'))).toEqual([
      'i4',
      'i1',
    ]);
    expect(wrapper.get('[data-item-id="i4"] a').attributes('href')).toBe('/projects/API/items/i4');
    expect(wrapper.find('.unscheduled').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says how to fill an empty Roadmap', async () => {
    const { wrapper } = await mountApp({
      path: '/roadmap',
      records: records.filter((r) => r.record.id !== 'i1' && r.record.id !== 'i2'),
    });
    expect(wrapper.get('.empty-state h2').text()).toBe('Nothing planned yet');
    wrapper.unmount();
  });
});
