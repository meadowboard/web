import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';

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

  it('stays away without exactly one known cycle', async () => {
    for (const path of ['/projects/WEB', '/projects/WEB?cycle=none', '/projects/WEB?cycle=nope']) {
      const { wrapper } = await mountApp({ path, records: RECORDS });
      expect(wrapper.find('section.cycle-summary').exists()).toBe(false);
      wrapper.unmount();
    }
  });
});
