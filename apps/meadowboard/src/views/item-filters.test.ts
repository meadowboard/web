import { describe, expect, it } from 'vite-plus/test';
import type { Field } from '../connection/config.ts';
import { fieldValueMatches, filterParam, isFieldParam } from './item-filters.ts';

const field = (type: Field['type']): Field => ({
  id: 'f',
  project_id: null,
  key: 'k',
  name: 'K',
  type,
  options: [],
  position: 0,
  archived_at: null,
  version: 1,
});

describe('custom field filters', () => {
  it('keeps them in f.<key> parameters', () => {
    expect(filterParam('field:severity')).toBe('f.severity');
    expect(filterParam('label')).toBe('label');
    expect(isFieldParam('f.severity')).toBe(true);
    expect(isFieldParam('f.')).toBe(false);
    expect(isFieldParam('fields')).toBe(false);
  });

  it.each([
    ['select', 'o1', ['o1'], true],
    ['select', 'o2', ['o1'], false],
    ['select', undefined, ['none'], true],
    ['select', 'o1', ['none'], false],
    ['actor', 'a1', ['a1', 'none'], true],
    ['multi_select', ['o1', 'o2'], ['o2'], true],
    ['multi_select', ['o1'], ['o3'], false],
    ['multi_select', [], ['none'], true],
    ['checkbox', true, ['true'], true],
    ['checkbox', undefined, ['false'], true],
    ['checkbox', false, ['true'], false],
  ] as const)('%s %j in %j: %s', (type, value, wanted, expected) => {
    expect(fieldValueMatches(field(type), value, wanted)).toBe(expected);
  });
});
