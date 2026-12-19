import type { Mutation } from '@meadowboard/sync-core';
import { describe, expect, it } from 'vite-plus/test';
import { PENDING_MARK_DELAY_MS, pendingItems } from './pending-items.ts';

const NOW = Date.parse('2026-12-19T10:00:00Z');

const mutation = (
  itemId: string | undefined,
  ageMs: number,
  name = 'updateItemFields',
): Mutation => ({
  client_mutation_id: `m-${itemId}-${ageMs}`,
  name,
  version: 1,
  args: itemId ? { item_id: itemId } : {},
  issued_at: new Date(NOW - ageMs).toISOString(),
});

describe('pendingItems', () => {
  it('marks nothing for a change younger than the delay, and says when to look again', () => {
    expect(pendingItems([mutation('a', 500)], NOW, true)).toEqual({
      ids: new Set(),
      nextInMs: PENDING_MARK_DELAY_MS - 500,
    });
  });

  it('marks an item once its change is as old as the delay', () => {
    const { ids, nextInMs } = pendingItems(
      [mutation('a', PENDING_MARK_DELAY_MS), mutation('b', 1500)],
      NOW,
      true,
    );
    expect([...ids]).toEqual(['a']);
    expect(nextInMs).toBe(PENDING_MARK_DELAY_MS - 1500);
  });

  it('marks every changed item at once while offline', () => {
    const { ids, nextInMs } = pendingItems([mutation('a', 10), mutation('b', 0)], NOW, false);
    expect([...ids]).toEqual(['a', 'b']);
    expect(nextInMs).toBeUndefined();
  });

  it('marks a new item by the id it is created with', () => {
    expect(pendingItems([mutation('new', 3000, 'createItem')], NOW, true).ids).toEqual(
      new Set(['new']),
    );
  });

  it('ignores changes that are not on an item', () => {
    expect(pendingItems([mutation(undefined, 5000, 'setPreferences')], NOW, true)).toEqual({
      ids: new Set(),
    });
  });

  it('marks a change with an unreadable time rather than never', () => {
    const broken = { ...mutation('a', 0), issued_at: 'soon' };
    expect(pendingItems([broken], NOW, true).ids).toEqual(new Set(['a']));
  });
});
