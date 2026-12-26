import { describe, expect, it } from 'vite-plus/test';
import type { Item, Status } from '../workspace/index.ts';
import { formatTableSort, nextTableSort, parseTableSort, sortItems } from './table-sort.ts';

const item = (id: string, rank: string, extra: Partial<Item> = {}): Item => ({
  id,
  project_id: 'p1',
  title: id,
  status_id: 's1',
  rank,
  version: 1,
  ...extra,
});

const context = {
  collator: new Intl.Collator('en', { sensitivity: 'base' }),
  statusById: new Map<string, Status>([
    [
      's1',
      { id: 's1', project_id: 'p1', name_key: null, name: 'Todo', category: 'todo', position: 0 },
    ],
    [
      's2',
      { id: 's2', project_id: 'p1', name_key: null, name: 'Done', category: 'done', position: 1 },
    ],
  ]),
  cycleById: new Map(),
  releaseById: new Map(),
  actorName: (id: string) => ({ a1: 'Zoe', a2: 'adam' })[id],
};
const ids = (items: Item[]) => items.map((i) => i.id);

describe('table sort', () => {
  it('reads and writes the sort parameter like the list', () => {
    expect(parseTableSort('due')).toEqual({ column: 'due', descending: false });
    expect(parseTableSort('-estimate')).toEqual({ column: 'estimate', descending: true });
    expect(parseTableSort('labels')).toBeUndefined();
    expect(parseTableSort('')).toBeUndefined();
    expect(formatTableSort({ column: 'due', descending: true })).toBe('-due');
    expect(formatTableSort(undefined)).toBe('');
  });

  it('orders by when items entered their status, counting unmoved items from creation', () => {
    const items = [
      item('a', 'a', {
        created_at: '2026-12-01T09:00:00Z',
        status_changed_at: '2026-12-20T09:00:00Z',
      }),
      item('b', 'b', { created_at: '2026-12-10T09:00:00Z' }),
      item('c', 'c', { created_at: '2026-12-01T09:00:00Z' }),
    ];
    expect(ids(sortItems(items, { column: 'changed', descending: false }, context))).toEqual([
      'c',
      'b',
      'a',
    ]);
    expect(parseTableSort('-changed')).toEqual({ column: 'changed', descending: true });
  });

  it('cycles a column through ascending, descending and the manual order', () => {
    const asc = nextTableSort(undefined, 'title');
    expect(asc).toEqual({ column: 'title', descending: false });
    const desc = nextTableSort(asc, 'title');
    expect(desc).toEqual({ column: 'title', descending: true });
    expect(nextTableSort(desc, 'title')).toBeUndefined();
    expect(nextTableSort(desc, 'due')).toEqual({ column: 'due', descending: false });
  });

  it.each([
    ['manual order without a sort', undefined, ['c', 'a', 'b']],
    ['due ascending, missing last', { column: 'due', descending: false }, ['a', 'b', 'c']],
    ['due descending, missing still last', { column: 'due', descending: true }, ['b', 'a', 'c']],
    ['estimate ascending', { column: 'estimate', descending: false }, ['b', 'a', 'c']],
    ['status by workflow position', { column: 'status', descending: false }, ['c', 'a', 'b']],
    [
      'priority, urgent first, none last',
      { column: 'priority', descending: false },
      ['b', 'a', 'c'],
    ],
    ['assignee by name, ignoring case', { column: 'assignee', descending: false }, ['b', 'a', 'c']],
  ] as const)('sorts by %s', (_name, sort, expected) => {
    const items = [
      item('a', 'b', { due_on: '2026-12-01', estimate: 5, priority: 3, assignee_actor_id: 'a1' }),
      item('b', 'c', {
        due_on: '2026-12-09',
        estimate: 2,
        priority: 1,
        status_id: 's2',
        assignee_actor_id: 'a2',
      }),
      item('c', 'a', { priority: 0 }),
    ];
    expect(ids(sortItems(items, sort, context))).toEqual(expected);
  });

  it('sorts by a custom field like a query, missing values last and ties in manual order', () => {
    expect(parseTableSort('-field:points')).toEqual({ column: 'field:points', descending: true });
    expect(parseTableSort('field:Bad')).toBeUndefined();
    const points = (value?: unknown) =>
      value === undefined ? {} : { custom_fields: { workspace: { points: value as number } } };
    const items = [
      item('none', 'a'),
      item('eight', 'b', points(8)),
      item('two', 'c', points(2)),
      item('text', 'd', points('2')),
      item('two-again', '0', points(2)),
    ];
    expect(ids(sortItems(items, { column: 'field:points', descending: false }, context))).toEqual([
      'two-again',
      'two',
      'eight',
      'text',
      'none',
    ]);
    expect(ids(sortItems(items, { column: 'field:points', descending: true }, context))).toEqual([
      'text',
      'eight',
      'two-again',
      'two',
      'none',
    ]);
  });

  it('keeps the manual order among ties', () => {
    const items = [item('x', 'b', { estimate: 1 }), item('y', 'a', { estimate: 1 })];
    expect(ids(sortItems(items, { column: 'estimate', descending: true }, context))).toEqual([
      'y',
      'x',
    ]);
  });
});
