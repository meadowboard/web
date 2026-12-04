import { describe, expect, it } from 'vite-plus/test';
import type { Item } from '../workspace/index.ts';
import { stepMove, type MoveStep } from './list-moves.ts';

const item = (id: string): Item => ({ id, project_id: 'p', title: id, status_id: 's', version: 1 });
const group = ['a', 'b', 'c', 'd'].map(item);

describe('stepMove', () => {
  it.each<[string, MoveStep, string | null | undefined]>([
    ['c', 'up', 'a'],
    ['b', 'up', null],
    ['a', 'up', undefined],
    ['b', 'down', 'c'],
    ['d', 'down', undefined],
    ['c', 'top', null],
    ['a', 'top', undefined],
    ['b', 'bottom', 'd'],
    ['d', 'bottom', undefined],
  ])('%s %s goes after %s', (id, step, after) => {
    const move = stepMove(
      group,
      group.find((i) => i.id === id)!,
      step,
    );
    expect(move === undefined ? undefined : (move.after?.id ?? null)).toBe(after);
  });

  it('does nothing for an item that is not in the group', () => {
    expect(stepMove(group, item('x'), 'up')).toBeUndefined();
  });
});
