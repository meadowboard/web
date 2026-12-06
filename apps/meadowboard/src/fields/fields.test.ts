import { describe, expect, it } from 'vite-plus/test';
import type { Field } from '../connection/config.ts';
import { checkOptions, deriveKey, fieldsOf, keyTaken, planMove } from './fields.ts';

const field = (id: string, position: number, extra: Partial<Field> = {}): Field => ({
  id,
  project_id: null,
  key: id,
  name: id,
  type: 'text',
  options: [],
  position,
  archived_at: null,
  version: 1,
  ...extra,
});

describe('deriveKey', () => {
  it.each([
    ['Severity', 'severity'],
    ['Customer name', 'customer_name'],
    ['Zákazník – ČR', 'zakaznik_cr'],
    ['  3D model ', 'd_model'],
    ['2024', 'f_2024'],
    ['!!!', ''],
    ['A'.repeat(40), 'a'.repeat(32)],
    ['Story points (estimate)', 'story_points_estimate'],
  ])('%j → %j', (name, key) => {
    expect(deriveKey(name)).toBe(key);
  });
});

describe('keyTaken', () => {
  const fields = [field('severity', 0), field('budget', 0, { project_id: 'p1' })];
  it.each([
    ['severity', null, true],
    ['severity', 'p2', true],
    ['budget', null, true],
    ['budget', 'p1', true],
    ['budget', 'p2', false],
    ['customer', null, false],
  ] as const)('%s in %s → %s', (key, projectId, taken) => {
    expect(keyTaken(key, projectId, fields)).toBe(taken);
  });
});

describe('fieldsOf', () => {
  it('lists one scope by position, then id', () => {
    const fields = [
      field('c', 10),
      field('b', 0),
      field('a', 0),
      field('p', 0, { project_id: 'p1' }),
    ];
    expect(fieldsOf(fields, null).map((f) => f.id)).toEqual(['a', 'b', 'c']);
    expect(fieldsOf(fields, 'p1').map((f) => f.id)).toEqual(['p']);
  });
});

describe('planMove', () => {
  it('swaps two distinct positions', () => {
    const fields = [field('a', 0), field('b', 5), field('c', 9)];
    expect(planMove(fields, 1, 1)).toEqual([
      { field_id: 'b', position: 9 },
      { field_id: 'c', position: 5 },
    ]);
    expect(planMove(fields, 0, -1)).toEqual([]);
    expect(planMove(fields, 2, 1)).toEqual([]);
  });

  it('renumbers the scope first when positions repeat', () => {
    const fields = [field('a', 0), field('b', 0), field('c', 0)];
    expect(planMove(fields, 0, 1).toSorted((x, y) => x.field_id.localeCompare(y.field_id))).toEqual(
      [
        { field_id: 'a', position: 10 },
        { field_id: 'b', position: 0 },
        { field_id: 'c', position: 20 },
      ],
    );
  });
});

describe('checkOptions', () => {
  it('finds empty, long and repeated names', () => {
    expect(
      checkOptions([
        { id: '1', name: 'Low', color: 'gray' },
        { id: '2', name: ' ', color: 'gray' },
        { id: '3', name: 'low', color: 'red' },
        { id: '4', name: 'x'.repeat(51), color: 'red' },
      ]),
    ).toEqual([
      { id: '2', key: 'fields.error.optionName' },
      { id: '3', key: 'fields.error.optionTaken' },
      { id: '4', key: 'fields.error.optionTooLong' },
    ]);
  });
});
