import { describe, expect, it } from 'vite-plus/test';
import type { PublicItem, PublicRelease, PublicStatus } from './api.ts';
import { buildBoard, buildRoadmap, DONE_SHOWN, daysBetween } from './roadmap.ts';

const statuses: PublicStatus[] = [
  { id: 'b', name: null, name_key: 'status.backlog', category: 'backlog', position: 0 },
  { id: 't', name: null, name_key: 'status.todo', category: 'todo', position: 1 },
  { id: 'p', name: null, name_key: 'status.in_progress', category: 'in_progress', position: 2 },
  { id: 'd', name: null, name_key: 'status.done', category: 'done', position: 3 },
  { id: 'c', name: null, name_key: 'status.cancelled', category: 'cancelled', position: 4 },
];

let next = 1;
function item(status_id: string, extra: Partial<PublicItem> = {}): PublicItem {
  const number = next++;
  return {
    id: `i${number}`,
    project_id: 'p1',
    number,
    title: `Item ${number}`,
    body_md: '',
    status_id,
    priority: 0,
    release_id: null,
    parent_item_id: null,
    label_ids: [],
    start_on: null,
    due_on: null,
    rank: `a${String(number).padStart(3, '0')}`,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: `2026-12-01T00:00:${String(number % 60).padStart(2, '0')}Z`,
    ...extra,
  };
}
const release = (id: string, extra: Partial<PublicRelease> = {}): PublicRelease => ({
  id,
  name: id,
  description_md: '',
  starts_on: null,
  target_on: null,
  released_at: null,
  ...extra,
});

describe('buildRoadmap', () => {
  it('orders upcoming releases by target day, undated last, and shipped ones newest first', () => {
    const releases = [
      release('undated'),
      release('later', { target_on: '2027-03-01' }),
      release('soon', { target_on: '2027-01-10' }),
      release('old', { released_at: '2026-10-01T10:00:00Z' }),
      release('recent', { released_at: '2026-11-20T10:00:00Z' }),
    ];
    const roadmap = buildRoadmap({ statuses, releases, items: [] });
    expect(roadmap.upcoming.map((entry) => entry.release.id)).toEqual(['soon', 'later', 'undated']);
    expect(roadmap.shipped.map((entry) => entry.release.id)).toEqual(['recent', 'old']);
  });

  it('counts a release’s progress without cancelled items, grown items first', () => {
    const items = [
      item('t', { release_id: 'r' }),
      item('d', { release_id: 'r' }),
      item('p', { release_id: 'r' }),
      item('c', { release_id: 'r' }),
      item('b', { release_id: 'r' }),
    ];
    const [entry] = buildRoadmap({ statuses, releases: [release('r')], items }).upcoming;
    expect(entry).toMatchObject({ done: 1, inProgress: 1, waiting: 2 });
    expect(entry!.items.map((entry) => entry.status_id)).toEqual(['d', 'p', 't', 'b']);
  });

  it('puts open work that no upcoming release holds into now, next and later by rank', () => {
    const items = [
      item('p', { rank: 'b' }),
      item('p', { rank: 'a' }),
      item('t'),
      item('b'),
      item('d'),
      item('c'),
      item('p', { release_id: 'upcoming' }),
      // Still open after its release shipped: it is not planned any more.
      item('t', { release_id: 'shipped' }),
    ];
    const roadmap = buildRoadmap({
      statuses,
      releases: [release('upcoming'), release('shipped', { released_at: '2026-11-01T00:00:00Z' })],
      items,
    });
    expect(roadmap.now.map((entry) => entry.rank)).toEqual(['a', 'b']);
    expect(roadmap.next).toHaveLength(2);
    expect(roadmap.later).toHaveLength(1);
  });
});

describe('buildBoard', () => {
  it('has a column per status in order, leaves out cancelled, and sorts by rank', () => {
    const items = [item('t', { rank: 'z' }), item('t', { rank: 'm' }), item('c')];
    const columns = buildBoard({ statuses, items });
    expect(columns.map((column) => column.status.id)).toEqual(['b', 't', 'p', 'd']);
    expect(columns[1]!.items.map((entry) => entry.rank)).toEqual(['m', 'z']);
  });

  it('shows only the most recently changed done items', () => {
    const items = Array.from({ length: DONE_SHOWN + 5 }, (_, index) =>
      item('d', { updated_at: `2026-11-${String(index + 1).padStart(2, '0')}T00:00:00Z` }),
    );
    const done = buildBoard({ statuses, items }).find((column) => column.status.id === 'd')!;
    expect(done.total).toBe(DONE_SHOWN + 5);
    expect(done.items).toHaveLength(DONE_SHOWN);
    expect(done.items[0]!.updated_at).toBe('2026-11-25T00:00:00Z');
  });
});

describe('daysBetween', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-12-07', '2026-12-20')).toBe(13);
    expect(daysBetween('2026-12-07', '2026-12-01')).toBe(-6);
  });
});
