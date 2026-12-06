import { describe, expect, it } from 'vite-plus/test';
import type { Field } from '../connection/config.ts';
import type { Item } from '../workspace/index.ts';
import { laneKeys, laneName, lanesOf, movedFieldValue, NO_LANE } from './lanes.ts';

const field = (type: Field['type'], extra: Partial<Field> = {}): Field =>
  ({
    id: 'f1',
    project_id: null,
    key: 'area',
    name: 'Area',
    type,
    options: [
      { id: 'o-web', name: 'Web', color: 'blue' },
      { id: 'o-api', name: 'API', color: 'green' },
      { id: 'o-docs', name: 'Docs', color: 'gray' },
    ],
    position: 0,
    archived_at: null,
    version: 1,
    ...extra,
  }) as Field;

const item = (value: unknown, extra: Partial<Item> = {}) =>
  ({
    id: 'i1',
    priority: 0,
    assignee_actor_id: null,
    custom_fields: value === undefined ? {} : { workspace: { area: value } },
    ...extra,
  }) as unknown as Item;

const t = (key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key;
const actors = new Map([['a1', { display_name: 'Zoë' }]]);
const collator = new Intl.Collator('en');

describe('lanesOf', () => {
  it.each([
    ['a choice', 'o-api', ['o-api']],
    ['several choices', ['o-web', 'o-docs'], ['o-web', 'o-docs']],
    ['no value', undefined, [NO_LANE]],
    ['an empty list', [], [NO_LANE]],
    ['a value of the wrong shape', 3, [NO_LANE]],
  ])('puts an item with %s in its groups', (_, value, lanes) => {
    expect(lanesOf(item(value), 'field:area')).toEqual(lanes);
  });

  it('keeps the built-in groupings', () => {
    expect(lanesOf(item(undefined, { priority: 2 }), 'priority')).toEqual(['2']);
    expect(lanesOf(item(undefined, { assignee_actor_id: 'a1' }), 'assignee')).toEqual(['a1']);
  });
});

describe('laneName', () => {
  it('names options, people and the group without a value', () => {
    const select = field('select');
    expect(laneName(t, 'field:area', 'o-api', actors, select)).toBe('API');
    expect(laneName(t, 'field:area', 'o-gone', actors, select)).toBe('items.group.unknownOption');
    expect(laneName(t, 'field:area', NO_LANE, actors, select)).toBe(
      'items.group.noField {"field":"Area"}',
    );
    expect(laneName(t, 'field:owner', 'a1', actors, field('actor', { options: [] }))).toBe('Zoë');
  });
});

describe('laneKeys', () => {
  it('orders options as the field does, then items without a value', () => {
    const items = [item(['o-docs', 'o-web']), item(undefined), item('o-api')];
    const select = field('multi_select');
    const name = (key: string) => laneName(t, 'field:area', key, actors, select);
    expect(laneKeys(items, 'field:area', name, collator, select)).toEqual([
      'o-web',
      'o-api',
      'o-docs',
      NO_LANE,
    ]);
  });
});

describe('movedFieldValue', () => {
  it('sets a single choice or person, or clears it', () => {
    expect(movedFieldValue(field('select'), 'o-web', 'o-web', 'o-api')).toBe('o-api');
    expect(movedFieldValue(field('select'), 'o-web', 'o-web', NO_LANE)).toBeNull();
  });

  it('swaps one choice of several for another, in the field order', () => {
    const multi = field('multi_select');
    expect(movedFieldValue(multi, ['o-docs', 'o-api'], 'o-docs', 'o-web')).toEqual([
      'o-web',
      'o-api',
    ]);
    expect(movedFieldValue(multi, ['o-docs', 'o-api'], 'o-docs', 'o-api')).toEqual(['o-api']);
    expect(movedFieldValue(multi, ['o-docs'], 'o-docs', NO_LANE)).toBeNull();
    expect(movedFieldValue(multi, undefined, NO_LANE, 'o-web')).toEqual(['o-web']);
  });
});
