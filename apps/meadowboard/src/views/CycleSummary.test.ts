import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { localToday } from './releases.ts';

enableAutoUnmount(afterEach);

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'todo'],
      ['s2', 'done'],
    ] as const
  ).map(([id, category], position) => ({
    kind: 'status',
    record: {
      id,
      project_id: 'p1',
      name_key: `status.${category}`,
      name: null,
      category,
      position,
    },
  })),
  {
    kind: 'cycle',
    record: {
      id: 'c1',
      project_id: 'p1',
      name: 'Sprint 9',
      starts_on: '2026-12-14',
      ends_on: '2026-12-27',
      goal: 'Ship the new sign-in page',
      version: 1,
    },
  },
  {
    kind: 'cycle',
    record: {
      id: 'c2',
      project_id: 'p1',
      name: 'Sprint 10',
      starts_on: '2026-12-28',
      ends_on: '2027-01-10',
      version: 1,
    },
  },
  ...(
    [
      ['i1', 's1', 'c1'],
      ['i2', 's2', 'c1'],
      ['i3', 's1', 'c2'],
    ] as const
  ).map(([id, status_id, cycle_id], n) => ({
    kind: 'item',
    record: {
      id,
      project_id: 'p1',
      title: `Item ${n}`,
      status_id,
      cycle_id,
      rank: `a${n}`,
      version: 1,
    },
  })),
];

describe('CycleSummary', () => {
  it('says what the cycle is while the list shows one cycle', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?cycle=c1', records: RECORDS });
    const summary = wrapper.get('section.cycle-summary');
    expect(summary.get('h2').text()).toBe('Sprint 9');
    expect(summary.findAll('.meta span').map((span) => span.text())).toEqual([
      // Intl puts thin spaces around the dash.
      'Dec 14\u2009–\u200927, 2026',
      '1 open item, 1 done',
    ]);
    expect(summary.get('.goal').text()).toBe('Ship the new sign-in page');
    const links = summary.findAll('a');
    expect(links.map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Burn-up', '/projects/WEB/insights?cycle=c1'],
      ['All cycles', '/projects/WEB/cycles'],
    ]);
    expect(links[0]!.attributes('aria-label')).toBe('Burn-up chart for Sprint 9');
  });

  it('shows on the board too', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board?cycle=c2', records: RECORDS });
    expect(wrapper.get('section.cycle-summary h2').text()).toBe('Sprint 10');
  });

  it('compares the work planned in a coming cycle with what recent cycles finished', async () => {
    const day = (offset: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return localToday(date);
    };
    const cycle = (id: string, name: string, start: number, end: number) => ({
      kind: 'cycle',
      record: { id, project_id: 'p1', name, starts_on: day(start), ends_on: day(end), version: 1 },
    });
    const item = (id: string, status_id: string, cycle_id: string, estimate: number) => ({
      kind: 'item',
      record: { id, project_id: 'p1', title: id, status_id, cycle_id, estimate, rank: id },
    });
    const records = (features: string[]) => [
      {
        kind: 'project',
        record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null, features },
      },
      ...RECORDS.filter((r) => r.kind === 'status'),
      cycle('past1', 'Sprint 1', -28, -15),
      cycle('past2', 'Sprint 2', -14, -1),
      cycle('next', 'Sprint 3', 0, 13),
      item('a', 's2', 'past1', 3),
      item('b', 's2', 'past1', 2),
      item('c', 's2', 'past2', 5),
      item('d', 's1', 'past2', 1),
      item('e', 's1', 'next', 8),
      item('f', 's1', 'next', 1),
      item('g', 's1', 'next', 2),
    ];
    const counted = await mountApp({ path: '/projects/WEB?cycle=next', records: records([]) });
    const summary = counted.wrapper.get('section.cycle-summary');
    expect(summary.get('.plan').text()).toBe(
      '3 items planned. Recent cycles finished 1.5 items on average.',
    );
    expect(summary.findAll('a').map((a) => [a.text(), a.attributes('href')])).toContainEqual([
      'Velocity',
      '/projects/WEB/insights?chart=velocity',
    ]);
    counted.wrapper.unmount();

    const estimated = await mountApp({
      path: '/projects/WEB?cycle=next',
      records: records(['cycles', 'estimates']),
    });
    expect(estimated.wrapper.get('section.cycle-summary .plan').text()).toBe(
      '11 estimate points planned. Recent cycles finished 5 points on average.',
    );
    estimated.wrapper.unmount();

    // An ended cycle needs no planning.
    const ended = await mountApp({ path: '/projects/WEB?cycle=past2', records: records([]) });
    expect(ended.wrapper.find('section.cycle-summary .plan').exists()).toBe(false);
  });

  it("offers to move an ended cycle's open items on to the next cycle", async () => {
    const day = (offset: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return localToday(date);
    };
    const cycle = (id: string, name: string, start: number, end: number) => ({
      kind: 'cycle',
      record: { id, project_id: 'p1', name, starts_on: day(start), ends_on: day(end), version: 1 },
    });
    const item = (id: string, status_id: string, cycle_id: string) => ({
      kind: 'item',
      record: { id, project_id: 'p1', title: id, status_id, cycle_id, rank: id, version: 3 },
    });
    const records = (archived_at: string | null) => [
      { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at } },
      ...RECORDS.filter((r) => r.kind === 'status'),
      cycle('past', 'Sprint 1', -14, -1),
      cycle('now', 'Sprint 2', 0, 13),
      item('a', 's1', 'past'),
      item('b', 's2', 'past'),
      item('c', 's1', 'now'),
    ];

    // A running cycle, and the last one, have nothing to move.
    const running = await mountApp({ path: '/projects/WEB?cycle=now', records: records(null) });
    expect(running.wrapper.find('section.cycle-summary .carry').exists()).toBe(false);
    running.wrapper.unmount();
    // Nor does an archived project, which can't be changed.
    const archived = await mountApp({
      path: '/projects/WEB?cycle=past',
      records: records('2026-12-01T00:00:00Z'),
    });
    expect(archived.wrapper.find('section.cycle-summary .carry').exists()).toBe(false);
    archived.wrapper.unmount();

    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB?cycle=past',
      records: records(null),
    });
    const button = wrapper.get('section.cycle-summary .carry button');
    expect(button.text()).toBe('Move 1 open item to Sprint 2');
    await button.trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['updateItemFields', { item_id: 'a', fields: { cycle_id: 'now' } }, { item_version: 3 }],
    ]);
    expect(document.body.textContent).toContain('Moved 1 open item to Sprint 2.');
    // The button is gone, so focus moves to the cycle's heading.
    expect(wrapper.find('section.cycle-summary .carry').exists()).toBe(false);
    expect(document.activeElement).toBe(wrapper.get('section.cycle-summary h2').element);
    wrapper.unmount();
  });

  it('stays away without exactly one known cycle', async () => {
    for (const path of ['/projects/WEB', '/projects/WEB?cycle=none', '/projects/WEB?cycle=nope']) {
      const { wrapper } = await mountApp({ path, records: RECORDS });
      expect(wrapper.find('section.cycle-summary').exists()).toBe(false);
      wrapper.unmount();
    }
  });
});
