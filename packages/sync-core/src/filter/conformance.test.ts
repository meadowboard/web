/// <reference types="vite-plus/client" />
import { describe, expect, it } from 'vite-plus/test';
import fixture from '../../conformance/filters/fixture.json';
import {
  compareItemsBy,
  FilterError,
  isFilterOrder,
  matchesFilter,
  parseFilter,
  type FilterableItem,
  type FilterContext,
  type FilterOrder,
} from './filter.ts';

/**
 * Runs the filter conformance vectors (`specs/filters/conformance/` in
 * meadowboard/server, copied into `conformance/filters/` at the revision in its
 * SPECS_REF) against the local evaluator.
 */

interface Case {
  name: string;
  filter: unknown;
  order_by?: unknown;
  include_archived?: boolean;
  expect?: string[];
  expect_ordered?: string[];
  invalid?: string;
}

const files = import.meta.glob<{ cases: Case[] }>('../../conformance/filters/*.json', {
  eager: true,
  import: 'default',
});

const statusCategory = new Map(fixture.statuses.map((s) => [s.id, s.category]));
const projects = new Map(fixture.projects.map((p) => [p.id, p]));
const ctx: FilterContext = {
  statusCategory: (id) => statusCategory.get(id),
  projectTeam: (id) => projects.get(id)?.team_id ?? null,
};
const moment = { today: fixture.today, now: new Date(fixture.now), me: fixture.me };
const items = fixture.items as FilterableItem[];

function run(c: Case): string[] {
  const node = parseFilter(c.filter, moment);
  const order: FilterOrder =
    c.order_by === undefined ? { field: 'rank' } : (c.order_by as FilterOrder);
  if (!isFilterOrder(order)) throw new Error('invalid order in vector');
  return items
    .filter((it) => c.include_archived || !projects.get(it.project_id)?.archived)
    .filter((it) => matchesFilter(node, it, ctx))
    .sort(compareItemsBy(order))
    .map((it) => it.id);
}

describe('filter conformance vectors', () => {
  const entries = Object.entries(files).filter(([path]) => !path.endsWith('/fixture.json'));
  it('finds the vectors', () => {
    expect(entries.length).toBeGreaterThanOrEqual(6);
  });
  for (const [path, file] of entries) {
    describe(path.split('/').pop()!, () => {
      for (const c of file.cases) {
        it(c.name, () => {
          if (c.invalid === '/order_by') {
            expect(isFilterOrder(c.order_by)).toBe(false);
          } else if (c.invalid !== undefined) {
            let err: unknown;
            try {
              parseFilter(c.filter, moment);
            } catch (e) {
              err = e;
            }
            expect(err).toBeInstanceOf(FilterError);
            expect((err as FilterError).pointer).toBe(c.invalid);
          } else if (c.expect_ordered) {
            expect(run(c)).toEqual(c.expect_ordered);
          } else {
            expect(run(c).sort()).toEqual([...(c.expect ?? [])].sort());
          }
        });
      }
    });
  }
});
