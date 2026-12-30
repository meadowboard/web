import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { clearRecent, RECENT_KEPT, recordVisit } from './recent.ts';
import { flush, mountApp } from './test-utils.ts';

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'project',
    record: { id: 'p2', key: 'OLD', name: 'Old', archived_at: '2026-01-01T00:00:00Z' },
  },
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', number: 1, title: 'One', status_id: 's1', version: 1 },
  },
];

describe('recent visits', () => {
  beforeEach(() => clearRecent());
  afterEach(() => clearRecent());

  it('records items and project views as the route changes, newest first, once each', async () => {
    const { wrapper, router } = await mountApp({ records: RECORDS, path: '/projects/WEB' });
    await router.push('/projects/WEB/items/i1');
    await router.push('/projects/WEB/board');
    await router.push('/projects/WEB/items/i1');
    await router.push('/search');
    await flush();
    expect(
      JSON.parse(localStorage.getItem('meadowboard.recent')!).map((v: { key: string }) => v.key),
    ).toEqual(['item:i1', 'board:p1', 'list:p1']);
    wrapper.unmount();
  });

  it('keeps a bounded list', async () => {
    for (let n = 0; n < RECENT_KEPT + 5; n++) recordVisit(`item:x${n}`, n);
    await flush();
    const kept = JSON.parse(localStorage.getItem('meadowboard.recent')!);
    expect(kept).toHaveLength(RECENT_KEPT);
    expect(kept[0]).toEqual({ key: `item:x${RECENT_KEPT + 4}`, at: RECENT_KEPT + 4 });
  });

  it('leaves out what no longer resolves, on For you', async () => {
    const { wrapper } = await mountApp({ records: RECORDS, path: '/search' });
    recordVisit('list:p2', Date.now() - 4000);
    recordVisit('board:p1', Date.now() - 3000);
    recordVisit('item:i1', Date.now() - 2000);
    recordVisit('item:gone', Date.now() - 1000);
    await wrapper.vm.$router.push('/');
    await flush();
    const rows = wrapper.findAll('section[aria-labelledby="home-opened"] li');
    expect(rows.map((row) => row.get('a').text())).toEqual(['One', 'Board in Website']);
    expect(rows[1]!.get('a').attributes('href')).toBe('/projects/WEB/board');
    wrapper.unmount();
  });
});
