import { describe, expect, it } from 'vite-plus/test';
import type { Item, Project, Status } from '../workspace/index.ts';
import { agingColumns, agingPoints } from './aging.ts';

const status = (id: string, project_id: string, category: string, position: number) =>
  ({ id, project_id, category, position, name_key: null, name: id }) as unknown as Status;
const project = (id: string) => ({ id, key: id.toUpperCase(), name: id }) as unknown as Project;
const item = (id: string, status_id: string, extra: Partial<Item> = {}) =>
  ({ id, project_id: 'p1', status_id, title: id, ...extra }) as unknown as Item;

const STATUSES = [
  status('todo', 'p1', 'todo', 0),
  status('review', 'p1', 'review', 3),
  status('doing', 'p1', 'in_progress', 1),
  status('qa', 'p1', 'in_progress', 2),
  status('done', 'p1', 'done', 4),
  status('other-doing', 'p2', 'in_progress', 0),
];
const NOW = Date.parse('2026-12-20T12:00:00Z');

describe('agingColumns', () => {
  it('has a column per working status of one project, in workflow order', () => {
    const columns = agingColumns(STATUSES, [project('p1')]);
    expect(columns.map((c) => c.key)).toEqual(['doing', 'qa', 'review']);
    expect(columns[0]!.status?.id).toBe('doing');
  });

  it('has a column per category across a team’s projects', () => {
    const columns = agingColumns(STATUSES, [project('p1'), project('p2')]);
    expect(columns.map((c) => c.categoryKey)).toEqual([
      'insights.series.in_progress',
      'insights.series.review',
    ]);
    expect([...columns[0]!.statusIds].toSorted()).toEqual(['doing', 'other-doing', 'qa']);
    expect([...columns[1]!.statusIds]).toEqual(['review']);
  });
});

describe('agingPoints', () => {
  const columns = agingColumns(STATUSES, [project('p1')]);

  it('lists the work under way, oldest in its status first', () => {
    const points = agingPoints(
      [
        item('a', 'doing', { status_changed_at: '2026-12-19T12:00:00Z' }),
        item('b', 'review', { status_changed_at: '2026-12-10T12:00:00Z' }),
        item('c', 'todo', { status_changed_at: '2026-01-01T00:00:00Z' }),
        item('d', 'done', { status_changed_at: '2026-01-01T00:00:00Z' }),
        item('e', 'qa', { created_at: '2026-12-15T12:00:00Z' }),
        item('f', 'qa', { status_changed_at: '2026-11-01T00:00:00Z', archived_at: '2026-12-01' }),
      ],
      columns,
      NOW,
    );
    expect(points.map((p) => [p.item.id, p.column, p.days])).toEqual([
      ['b', 2, 10],
      ['e', 1, 5],
      ['a', 0, 1],
    ]);
  });

  it('skips items with no date, and never counts below zero', () => {
    const points = agingPoints(
      [item('a', 'doing'), item('b', 'doing', { status_changed_at: '2026-12-21T00:00:00Z' })],
      columns,
      NOW,
    );
    expect(points.map((p) => [p.item.id, p.days])).toEqual([['b', 0]]);
  });
});
