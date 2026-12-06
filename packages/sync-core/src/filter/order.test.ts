import { describe, expect, it } from 'vite-plus/test';
import { compareItemsBy, isFilterOrder, type FilterableItem } from './filter.ts';

const item = (id: string, value?: unknown): FilterableItem =>
  ({
    id,
    custom_fields: value === undefined ? undefined : { workspace: { code: value } },
  }) as FilterableItem;

const order = (items: FilterableItem[], direction: 'asc' | 'desc') =>
  items.toSorted(compareItemsBy({ field: 'field:code', direction })).map((i) => i.id);

describe('ordering by a custom field', () => {
  const items = [
    item('a1', ['x']),
    item('a2', true),
    item('a3', 'Zeta'),
    item('a4', 'acme'),
    item('a5', 2.5),
    item('a6'),
    item('a7', -1),
    item('a8', 'Acme'),
    item('a9', false),
    item('b1', null),
  ];

  it('orders numbers, strings, booleans, then the rest, and missing values last', () => {
    expect(order(items, 'asc')).toEqual([
      'a7',
      'a5',
      'a4',
      'a8',
      'a3',
      'a9',
      'a2',
      'a1',
      'a6',
      'b1',
    ]);
  });

  it('reverses classes and values in desc, keeping missing values last and ties by id', () => {
    expect(order(items, 'desc')).toEqual([
      'a1',
      'a2',
      'a9',
      'a3',
      'a4',
      'a8',
      'a5',
      'a7',
      'a6',
      'b1',
    ]);
  });

  it('folds only ASCII letters and compares by code point', () => {
    const texts = [
      item('c1', 'Émile'),
      item('c2', 'zebra'),
      item('c3', '\u{1F600}'),
      item('c4', ''),
    ];
    expect(order(texts, 'asc')).toEqual(['c2', 'c1', 'c4', 'c3']);
  });

  it('accepts field:<key> orders with a valid key only', () => {
    expect(isFilterOrder({ field: 'field:severity' })).toBe(true);
    expect(isFilterOrder({ field: 'field:Bad' })).toBe(false);
    expect(isFilterOrder({ field: 'field:' })).toBe(false);
    expect(isFilterOrder({ field: `field:a${'b'.repeat(32)}` })).toBe(false);
  });
});
