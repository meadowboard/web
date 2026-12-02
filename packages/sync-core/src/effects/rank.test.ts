import { describe, expect, it } from 'vite-plus/test';
import { rankBetween } from './rank.ts';

describe('rankBetween', () => {
  it.each([
    [undefined, undefined],
    ['a', 'b'],
    ['a', 'a0'],
    ['a', 'a!'.replace('!', '"')],
    ['a~', 'b'],
    ['a~~~', 'b'],
    [undefined, 'a'],
    ['a', undefined],
    ['zz', undefined],
    ['~', undefined],
    ['a0', 'a1'],
    ['0193a7a0', '0193a7a1'],
  ])('finds a rank between %j and %j', (before, after) => {
    const rank = rankBetween(before, after)!;
    expect(rank).toBeTypeOf('string');
    if (before !== undefined) expect(rank > before).toBe(true);
    if (after !== undefined) expect(rank < after).toBe(true);
  });

  it('keeps working when inserting many times at the same spot', () => {
    let low = 'a';
    const high = 'b';
    for (let i = 0; i < 200; i++) {
      const next = rankBetween(low, high)!;
      expect(next > low && next < high).toBe(true);
      low = next;
    }
  });

  it.each([
    ['b', 'a'],
    ['a', 'a'],
    ['a', 'a!'],
  ])('gives up when nothing fits between %j and %j', (before, after) => {
    expect(rankBetween(before, after)).toBeUndefined();
  });
});
