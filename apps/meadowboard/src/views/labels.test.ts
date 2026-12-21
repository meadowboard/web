import { describe, expect, it } from 'vite-plus/test';
import type { Label } from '../workspace/index.ts';
import { chooseLabel, groupIds, pickableLabels } from './labels.ts';

const label = (id: string, name: string, parent: string | null = null): Label =>
  ({ id, project_id: 'p1', name, color: 'gray', parent_label_id: parent }) as Label;

// Sorted by name, as useItemLabels gives them.
const LABELS = [
  label('g1', 'Browser'),
  label('l1', 'Bug'),
  label('l2', 'Chrome', 'g1'),
  label('l3', 'Safari', 'g1'),
  label('l4', 'UI'),
  label('l5', 'Orphan', 'gone'),
];

describe('label groups', () => {
  it('finds the groups', () => {
    expect([...groupIds(LABELS)]).toEqual(['g1', 'gone']);
  });

  it('offers loose labels first, then each group’s labels, never a group', () => {
    expect(
      pickableLabels(LABELS).map(({ label, group }) => [label.name, group?.name ?? null]),
    ).toEqual([
      ['Bug', null],
      ['UI', null],
      ['Orphan', null],
      ['Chrome', 'Browser'],
      ['Safari', 'Browser'],
    ]);
  });

  it('keeps one label of a group when another is chosen', () => {
    expect(chooseLabel(LABELS, ['l1', 'l2'], 'l3')).toEqual(['l1', 'l3']);
    expect(chooseLabel(LABELS, ['l1', 'l2'], 'l4')).toEqual(['l1', 'l2', 'l4']);
    expect(chooseLabel(LABELS, ['l3'], 'l3')).toEqual(['l3']);
  });
});
