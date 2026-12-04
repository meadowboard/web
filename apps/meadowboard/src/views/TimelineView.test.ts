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
    const button = (name: string) => wrapper.findAll('button').find((b) => b.text() === name)!;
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
});
