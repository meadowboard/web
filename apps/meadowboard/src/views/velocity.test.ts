import { describe, expect, it } from 'vite-plus/test';
import type { Cycle, Item, Status } from '../workspace/index.ts';
import { averageVelocity, plannedWork, velocityPoints } from './velocity.ts';

const status = (id: string, category: string) => ({ id, category }) as unknown as Status;
const cycle = (id: string, starts_on: string, ends_on: string, project_id = 'p1') =>
  ({ id, project_id, name: id, starts_on, ends_on }) as unknown as Cycle;
const item = (id: string, cycle_id: string, status_id: string, extra: Partial<Item> = {}) =>
  ({ id, project_id: 'p1', cycle_id, status_id, title: id, ...extra }) as unknown as Item;

const STATUSES = [status('todo', 'todo'), status('done', 'done'), status('dropped', 'cancelled')];
const CYCLES = [
  cycle('c3', '2026-12-14', '2026-12-27'),
  cycle('c1', '2026-11-16', '2026-11-29'),
  cycle('c2', '2026-11-30', '2026-12-13'),
  cycle('next', '2026-12-28', '2027-01-10'),
  cycle('other', '2026-11-30', '2026-12-13', 'p2'),
];
const ITEMS = [
  item('a', 'c1', 'done', { estimate: 3 }),
  item('b', 'c1', 'done', { estimate: 5, archived_at: '2026-12-01T00:00:00Z' }),
  item('c', 'c1', 'todo', { estimate: 2 }),
  item('d', 'c1', 'dropped', { estimate: 8 }),
  item('e', 'c2', 'done'),
  item('f', 'c3', 'todo', { estimate: 1 }),
  item('g', 'next', 'todo', { estimate: 1 }),
  item('h', 'none', 'done', { estimate: 1 }),
];

describe('velocityPoints', () => {
  it('has the started cycles of the project, oldest first', () => {
    const points = velocityPoints(CYCLES, ITEMS, STATUSES, 'p1', 'count', '2026-12-20');
    expect(points.map((p) => p.cycle.id)).toEqual(['c1', 'c2', 'c3']);
    expect(points.map((p) => p.current)).toEqual([false, false, true]);
  });

  it('counts the planned items, leaving out cancelled ones, and the finished ones', () => {
    const [first, second] = velocityPoints(CYCLES, ITEMS, STATUSES, 'p1', 'count', '2026-12-20');
    expect(first).toMatchObject({ planned: 3, completed: 2 });
    expect(second).toMatchObject({ planned: 1, completed: 1 });
  });

  it('sums estimates, with no estimate counting as 0', () => {
    const [first, second] = velocityPoints(CYCLES, ITEMS, STATUSES, 'p1', 'estimate', '2026-12-20');
    expect(first).toMatchObject({ planned: 10, completed: 8 });
    expect(second).toMatchObject({ planned: 0, completed: 0 });
  });

  it('keeps the most recent cycles only', () => {
    const points = velocityPoints(CYCLES, ITEMS, STATUSES, 'p1', 'count', '2026-12-20', 2);
    expect(points.map((p) => p.cycle.id)).toEqual(['c2', 'c3']);
  });
});

describe('averageVelocity', () => {
  it('averages the finished work of the last three ended cycles', () => {
    const points = velocityPoints(CYCLES, ITEMS, STATUSES, 'p1', 'count', '2026-12-20');
    // c3 is still running, so only c1 (2) and c2 (1) count.
    expect(averageVelocity(points)).toEqual({ value: 1.5, cycles: 2 });
  });

  it('is undefined before any cycle has ended', () => {
    const points = velocityPoints(CYCLES, ITEMS, STATUSES, 'p1', 'count', '2026-11-20');
    expect(points.map((p) => p.cycle.id)).toEqual(['c1']);
    expect(averageVelocity(points)).toBeUndefined();
  });
});

describe('plannedWork', () => {
  it('counts or sums the items of one cycle, leaving out cancelled ones', () => {
    expect(plannedWork(ITEMS, STATUSES, 'c1', 'count')).toBe(3);
    expect(plannedWork(ITEMS, STATUSES, 'c1', 'estimate')).toBe(10);
    expect(plannedWork(ITEMS, STATUSES, 'next', 'count')).toBe(1);
    expect(plannedWork(ITEMS, STATUSES, 'empty', 'count')).toBe(0);
  });
});
