import { describe, expect, it } from 'vite-plus/test';
import type { Status } from '../workspace/index.ts';
import { MAX_ROWS, planImport, type ProjectContext } from './project-import.ts';

const status = (id: string, name: string | null, category: Status['category'], position: number) =>
  ({
    id,
    project_id: 'p1',
    name,
    name_key: name ? null : `status.${category}`,
    category,
    position,
    version: 1,
  }) as Status;

const PROJECT: ProjectContext = {
  statuses: [
    status('s3', null, 'done', 3),
    status('s1', null, 'todo', 1),
    status('s2', 'Doing', 'in_progress', 2),
    status('s4', 'Shipped', 'done', 4),
  ],
  statusName: (s) => s.name ?? { todo: 'To do', done: 'Done' }[s.category as 'todo' | 'done'],
  labels: [
    { id: 'l1', name: 'Bug' },
    { id: 'g1', name: 'Area' },
    { id: 'l2', name: 'Web', parent_label_id: 'g1' },
    { id: 'l3', name: 'Mobile', parent_label_id: 'g1' },
  ],
  people: [{ id: 'a1', display_name: 'Petr Novák' }],
};

describe('planImport', () => {
  it('maps each row to createItem args of this project', () => {
    const plan = planImport(
      [
        'Title,Description,Status,Priority,Labels,Assignee,Start,Due,Estimate',
        'Fix login,"Fails, sometimes.",doing,High,bug;Web,petr novák,2026-01-02,2026-01-09,3',
        'Ship it,,Closed,,,,,,',
        'Write docs,,TO DO,,Area;Web;Mobile,,,,',
        ',no title,,,,,,,',
      ].join('\n'),
      PROJECT,
    );
    expect(plan).toEqual({
      kind: 'ready',
      skipped: 1,
      unmatched: [],
      items: [
        {
          line: 2,
          title: 'Fix login',
          body_md: 'Fails, sometimes.',
          status_id: 's2',
          priority: 2,
          label_ids: ['l1', 'l2'],
          assignee_actor_id: 'a1',
          start_on: '2026-01-02',
          due_on: '2026-01-09',
          estimate: 3,
        },
        // "Closed" names no status here but points to the done category: its first status.
        { line: 3, title: 'Ship it', status_id: 's3' },
        // A label group is never put on an item, and only one label of a group is kept.
        { line: 4, title: 'Write docs', status_id: 's1', label_ids: ['l2'] },
      ],
    });
  });

  it('lists the values that match nothing, once each with their lines', () => {
    const plan = planImport(
      [
        'Title,Status,Labels,Owner',
        'A,Parked,Crash,Ann',
        'B,parked,crash;Bug,',
        'C,,Crash,Ann',
      ].join('\n'),
      PROJECT,
    );
    expect(plan.kind === 'ready' && plan.unmatched).toEqual([
      { kind: 'status', value: 'Parked', lines: [2, 3] },
      { kind: 'label', value: 'Crash', lines: [2, 3, 4] },
      { kind: 'person', value: 'Ann', lines: [2, 4] },
    ]);
    expect(plan.kind === 'ready' && plan.items.map((i) => i.label_ids)).toEqual([
      undefined,
      ['l1'],
      undefined,
    ]);
  });

  it('refuses a file without a title column or with too many rows', () => {
    expect(planImport('Key,Status\nA-1,Done\n', PROJECT)).toEqual({ kind: 'noTitle' });
    const big = ['Title', ...Array.from({ length: MAX_ROWS + 1 }, (_, i) => `Item ${i}`)].join(
      '\n',
    );
    expect(planImport(big, PROJECT)).toEqual({ kind: 'tooMany', rows: MAX_ROWS + 1 });
  });
});
