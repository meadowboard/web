import { describe, expect, it } from 'vite-plus/test';
import type { Item, Project, Status } from '../workspace/index.ts';
import { draftUpdate } from './update-draft.ts';

const t = (key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key;
const project = { id: 'p1', key: 'WEB', name: 'Website' } as Project;
const statuses = (
  [
    ['s1', 'todo'],
    ['s2', 'review'],
    ['s3', 'done'],
    ['s4', 'cancelled'],
  ] as const
).map(([id, category]) => ({ id, category }) as Status);
const item = (number: number | null, status_id: string, extra: Partial<Item> = {}) =>
  ({
    id: `i${number}`,
    project_id: 'p1',
    number,
    title: `Item ${number}`,
    status_id,
    status_changed_at: '2026-12-20T10:00:00Z',
    ...extra,
  }) as Item;
const now = new Date(2026, 11, 22, 12);
const since = Date.parse('2026-12-15T00:00:00Z');

describe('draftUpdate', () => {
  it('lists finished, under way and due work, and marks what is overdue', () => {
    const text = draftUpdate({
      t: t as never,
      project,
      statuses,
      since,
      now,
      items: [
        item(1, 's3'),
        item(2, 's2', { status_changed_at: '2026-12-18T10:00:00Z' }),
        item(3, 's1', { due_on: '2026-12-21' }),
        item(4, 's1', { due_on: '2027-01-05' }),
        // Due too late, cancelled, archived, in another project, or finished before `since`.
        item(5, 's1', { due_on: '2027-01-30' }),
        item(6, 's4', { due_on: '2026-12-23' }),
        item(7, 's3', { archived_at: '2026-12-20T10:00:00Z' }),
        item(8, 's3', { project_id: 'p2' }),
        item(9, 's3', { status_changed_at: '2026-12-14T10:00:00Z' }),
        // Not yet confirmed, so it has no number.
        item(null, 's2'),
      ],
    });
    expect(text).toBe(
      [
        '### updates.draft.finished\n\n- WEB-1 Item 1',
        '### updates.draft.underWay\n\n- WEB-2 Item 2\n- Item null',
        '### updates.draft.due\n\n- updates.draft.overdue {"item":"WEB-3 Item 3"}\n- WEB-4 Item 4',
      ].join('\n\n'),
    );
  });

  it('says how many more there are past ten, and nothing when there is nothing', () => {
    const many = Array.from({ length: 12 }, (_, n) => item(n + 1, 's3'));
    const text = draftUpdate({ t: t as never, project, statuses, since, now, items: many });
    expect(text.split('\n').at(-1)).toBe('- updates.draft.more {"count":2}');
    expect(text.split('\n').filter((l) => l.startsWith('- WEB-'))).toHaveLength(10);
    expect(draftUpdate({ t: t as never, project, statuses, since, now, items: [] })).toBe('');
  });
});
