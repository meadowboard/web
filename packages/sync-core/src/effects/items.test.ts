import { describe, expect, it } from 'vite-plus/test';
import type { LocalRecord } from '../protocol.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { itemEffects } from './items.ts';

const base: LocalRecord = {
  id: 'i1',
  project_id: 'p1',
  number: 7,
  title: 'Draft',
  status_id: 's1',
  priority: 0,
  labels: ['l1'],
  assignee_actor_id: null,
  version: 4,
};

function run(name: string, args: Record<string, unknown>): LocalRecord | undefined {
  const view: Tables = new Map();
  putRecord(view, 'item', base);
  itemEffects[name]!(view, { item_id: 'i1', ...args });
  return getRecord(view, 'item', 'i1');
}

describe('itemEffects', () => {
  it.each([
    ['setStatus', { status_id: 's2' }, { status_id: 's2' }],
    ['assign', { assignee_actor_id: 'a1' }, { assignee_actor_id: 'a1' }],
    ['assign', { assignee_actor_id: null }, { assignee_actor_id: null }],
    [
      'updateItemFields',
      { fields: { title: '  Ship it  ', priority: 2, cycle_id: null } },
      { title: 'Ship it', priority: 2, cycle_id: null },
    ],
    ['addLabel', { label_id: 'l2' }, { labels: ['l1', 'l2'] }],
    ['addLabel', { label_id: 'l1' }, { labels: ['l1'] }],
    ['removeLabel', { label_id: 'l1' }, { labels: [] }],
    ['removeLabel', { label_id: 'l9' }, { labels: ['l1'] }],
    [
      'setConfidential',
      { confidential: true, embargo_until: '2027-01-01T00:00:00Z' },
      { confidential: true, embargo_until: '2027-01-01T00:00:00Z' },
    ],
  ])('%s with %j changes only %j and increments the version', (name, args, expected) => {
    expect(run(name, args)).toEqual({ ...base, ...expected, version: 5 });
  });

  it('ignores fields updateItemFields does not allow', () => {
    expect(run('updateItemFields', { fields: { status_id: 's9', rank: 'a' } })).toEqual({
      ...base,
      version: 5,
    });
  });

  it('does nothing when the item is not in the local store', () => {
    const view: Tables = new Map();
    itemEffects.setStatus!(view, { item_id: 'missing', status_id: 's2' });
    expect(view.get('item')?.size ?? 0).toBe(0);
  });
});
