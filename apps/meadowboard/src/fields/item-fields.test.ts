import { describe, expect, it } from 'vite-plus/test';
import type { Field } from '../connection/config.ts';
import {
  applicableFields,
  parseInput,
  splitFields,
  toggleOption,
  valueInWords,
} from './item-fields.ts';

const field = (id: string, extra: Partial<Field> = {}): Field => ({
  id,
  project_id: null,
  key: id,
  name: id,
  type: 'text',
  options: [],
  position: 0,
  archived_at: null,
  version: 1,
  ...extra,
});

describe('applicableFields', () => {
  it("takes the workspace's then the project's fields, by position, without archived ones", () => {
    const fields = [
      field('p1', { project_id: 'p', position: 0 }),
      field('w2', { position: 10 }),
      field('w1', { position: 0 }),
      field('other', { project_id: 'q' }),
      field('gone', { archived_at: '2026-12-01T00:00:00Z' }),
      field('w0', { position: 10 }),
    ];
    expect(applicableFields(fields, 'p').map((f) => f.id)).toEqual(['w1', 'w0', 'w2', 'p1']);
  });
});

describe('splitFields', () => {
  const fields = Array.from({ length: 9 }, (_, i) => field(`f${i}`));
  it('shows all of six or fewer', () => {
    expect(splitFields(fields.slice(0, 6), () => null).more).toEqual([]);
  });

  it('shows fields with values, then empty ones up to six, in their order', () => {
    const values: Record<string, unknown> = { f7: 'x', f8: ['a'], f2: '' };
    const { shown, more } = splitFields(fields, (f) => values[f.id] as never);
    expect(shown.map((f) => f.id)).toEqual(['f0', 'f1', 'f2', 'f3', 'f7', 'f8']);
    expect(more.map((f) => f.id)).toEqual(['f4', 'f5', 'f6']);
  });

  it('shows every field with a value even past six', () => {
    const { shown, more } = splitFields(fields, (f) => (f.id === 'f0' ? null : 1));
    expect(shown).toHaveLength(8);
    expect(more.map((f) => f.id)).toEqual(['f0']);
  });
});

describe('parseInput', () => {
  it.each([
    ['text', '  hello ', 'hello'],
    ['text', '   ', null],
    ['text', 'x'.repeat(2001), undefined],
    ['number', '12.5', 12.5],
    ['number', '3,25', 3.25],
    ['number', 'twelve', undefined],
    ['url', 'https://example.com/a', 'https://example.com/a'],
    ['url', 'http://example.com', undefined],
    ['url', 'not a link', undefined],
    ['date', '2026-12-24', '2026-12-24'],
    ['date', '24.12.2026', undefined],
  ] as const)('%s %j → %j', (type, raw, expected) => {
    expect(parseInput(field('f', { type }), raw)).toEqual(expected);
  });
});

describe('toggleOption', () => {
  const tags = field('tags', {
    type: 'multi_select',
    options: [
      { id: 'a', name: 'A', color: 'red' },
      { id: 'b', name: 'B', color: 'blue' },
    ],
  });
  it('keeps option order and clears when none is left', () => {
    expect(toggleOption(tags, null, 'b', true)).toEqual(['b']);
    expect(toggleOption(tags, ['b'], 'a', true)).toEqual(['a', 'b']);
    expect(toggleOption(tags, ['a'], 'a', false)).toBeNull();
  });
});

describe('valueInWords', () => {
  const words = {
    actor: (id: string) => (id === 'a1' ? 'Jana' : undefined),
    day: (d: string) => `day ${d}`,
    number: (n: number) => `#${n}`,
    list: (v: string[]) => v.join(' and '),
    yes: 'Yes',
    no: 'No',
    unknown: '?',
    someone: 'Someone',
  };
  const options = [
    { id: 'a', name: 'Low', color: 'gray' as const },
    { id: 'b', name: 'High', color: 'red' as const },
  ];
  it.each([
    [field('f', { type: 'checkbox' }), true, 'Yes'],
    [field('f', { type: 'number' }), 3, '#3'],
    [field('f', { type: 'date' }), '2026-12-24', 'day 2026-12-24'],
    [field('f', { type: 'select', options }), 'b', 'High'],
    [field('f', { type: 'select', options }), 'zz', '?'],
    [field('f', { type: 'multi_select', options }), ['a', 'b'], 'Low and High'],
    [field('f', { type: 'actor' }), 'a1', 'Jana'],
    [field('f', { type: 'actor' }), 'a9', 'Someone'],
    [field('f', { type: 'text' }), 'x'.repeat(100), `${'x'.repeat(79)}…`],
  ])('%#', (f, value, expected) => {
    expect(valueInWords(f, value, words)).toBe(expected);
  });
});
