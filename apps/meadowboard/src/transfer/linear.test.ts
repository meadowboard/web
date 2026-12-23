import { describe, expect, it } from 'vite-plus/test';
import { readTable } from './csv.ts';
import { isLinear, readLinear } from './linear.ts';

const HEADERS =
  'ID,Team,Title,Description,Status,Estimate,Priority,Project ID,Project,Creator,Assignee,Labels,Cycle Number,Cycle Name,Cycle Start,Cycle End,Created,Updated,Started,Triaged,Completed,Canceled,Archived,Due Date,Parent issue,Initiatives,Project Milestone ID,Project Milestone,SLA Status';

const row = (fields: Record<string, string>) =>
  HEADERS.split(',')
    .map((h) => {
      const value = fields[h] ?? '';
      return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    })
    .join(',');

const read = (...rows: Record<string, string>[]) =>
  readLinear(readTable([HEADERS, ...rows.map(row)].join('\n')), {
    now: '2026-12-23T00:00:00.000Z',
    cycleName: (n) => `Cycle ${n}`,
  });

describe('readLinear', () => {
  it('recognises a Linear export by its columns', () => {
    expect(isLinear(readTable(HEADERS))).toBe(true);
    expect(isLinear(readTable('Issue key,Summary,Status'))).toBe(false);
  });

  it('reads an issue', () => {
    const { items, skipped } = read({
      ID: 'ENG-12',
      Team: 'Engineering',
      Title: 'Sync stalls',
      Description: 'Steps:\n1. Go offline',
      Status: 'In Review',
      Estimate: '3',
      Priority: 'High',
      Project: 'Sync',
      Creator: 'Jana',
      Assignee: 'Petr',
      Labels: 'bug, sync',
      'Cycle Number': '4',
      'Cycle Start': '2026-01-05T00:00:00.000Z',
      'Cycle End': '2026-01-19T00:00:00.000Z',
      Created: '2026-01-06 09:15:00.000 +01:00',
      Updated: '2026-01-07T10:00:00.000Z',
      'Due Date': '2026-01-20',
      'Parent issue': 'ENG-10',
      'Project Milestone': 'Beta',
    });
    expect(skipped).toBe(0);
    expect(items).toEqual([
      {
        ref: 'ENG-12',
        projectKey: 'ENG',
        projectName: 'Engineering',
        number: 12,
        title: 'Sync stalls',
        body: 'Steps:\n1. Go offline',
        status: { name: 'In Review', category: 'review' },
        priority: 2,
        assignee: 'Petr',
        creator: 'Jana',
        labels: ['bug', 'sync', 'Sync'],
        cycle: { key: '4', name: 'Cycle 4', startsOn: '2026-01-05', endsOn: '2026-01-19' },
        release: 'Beta',
        parentRef: 'ENG-10',
        dueOn: '2026-01-20',
        estimate: 3,
        createdAt: '2026-01-06T08:15:00.000Z',
        updatedAt: '2026-01-07T10:00:00.000Z',
        archivedAt: undefined,
        comments: [],
      },
    ]);
  });

  it.each([
    [{ Status: 'Backlog' }, 'backlog'],
    [{ Status: 'Todo' }, 'todo'],
    [{ Status: 'Shipping', Started: '2026-01-01' }, 'in_progress'],
    [{ Status: 'Shipping' }, 'todo'],
    [{ Status: 'Shipped', Completed: '2026-01-01' }, 'done'],
    [{ Status: 'Duplicate' }, 'cancelled'],
    [{ Status: 'Won’t do', Canceled: '2026-01-01' }, 'cancelled'],
  ])('maps status %o to %s', (fields, category) => {
    const { items } = read({ ID: 'ENG-1', Title: 'x', ...fields });
    expect(items[0]!.status.category).toBe(category);
  });

  it('leaves out rows without an id or title, and keeps Linear priorities', () => {
    const { items, skipped } = read(
      { ID: 'ENG-1', Title: 'Kept', Priority: 'Urgent' },
      { ID: '', Title: 'No id' },
      { ID: 'ENG-2', Title: '' },
      { ID: 'ENG-3', Title: 'Low', Priority: 'Low' },
    );
    expect(skipped).toBe(2);
    expect(items.map((i) => [i.title, i.priority])).toEqual([
      ['Kept', 1],
      ['Low', 4],
    ]);
  });
});
