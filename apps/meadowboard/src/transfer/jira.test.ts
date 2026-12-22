import { describe, expect, it } from 'vite-plus/test';
import { readTable } from './csv.ts';
import { isJira, jiraDateTime, readJira } from './jira.ts';

const HEADERS = [
  'Summary',
  'Issue key',
  'Issue id',
  'Issue Type',
  'Status',
  'Status Category',
  'Project key',
  'Project name',
  'Priority',
  'Resolution',
  'Assignee',
  'Assignee Id',
  'Reporter',
  'Reporter Id',
  'Created',
  'Updated',
  'Fix versions',
  'Fix versions',
  'Components',
  'Due date',
  'Labels',
  'Labels',
  'Description',
  'Sprint',
  'Custom field (Story point estimate)',
  'Parent',
  'Comment',
  'Comment',
];

const csv = (...rows: string[][]) =>
  [HEADERS, ...rows]
    .map((r) => r.map((v) => (/[",\n;]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(','))
    .join('\n');

const row = (fields: Partial<Record<string, string | string[]>>) => {
  const used = new Map<string, number>();
  return HEADERS.map((h) => {
    const value = fields[h];
    const n = used.get(h) ?? 0;
    used.set(h, n + 1);
    return Array.isArray(value) ? (value[n] ?? '') : n === 0 ? (value ?? '') : '';
  });
};

const read = (...rows: Partial<Record<string, string | string[]>>[]) =>
  readJira(readTable(csv(...rows.map(row))), { now: '2026-12-23T00:00:00.000Z' });

describe('readJira', () => {
  it('recognises a Jira export by its columns', () => {
    expect(isJira(readTable(HEADERS.join(',')))).toBe(true);
    expect(isJira(readTable('ID,Team,Title,Status'))).toBe(false);
  });

  it('reads an issue with repeated columns, people and comments', () => {
    const { items, skipped } = read(
      {
        Summary: 'Login fails',
        'Issue key': 'APP-7',
        'Issue id': '10007',
        'Issue Type': 'Bug',
        Status: 'Code Review',
        'Status Category': 'In Progress',
        'Project key': 'APP',
        'Project name': 'Mobile app',
        Priority: 'Highest',
        Assignee: 'Petr',
        'Assignee Id': 'acc-petr',
        Reporter: 'Jana',
        'Reporter Id': 'acc-jana',
        Created: '15/Jan/26 9:30 PM',
        Updated: '16/Jan/26 12:05 AM',
        'Fix versions': ['2.0', '2.1'],
        Components: 'Auth',
        'Due date': '20/Jan/26 12:00 AM',
        Labels: ['ios', 'login'],
        Description: 'h1. Steps',
        Sprint: 'Sprint 4',
        'Custom field (Story point estimate)': '5.0',
        Parent: '10001',
        Comment: ['16/Jan/26 10:00 AM;acc-petr;Looking; it fails', '17/Jan/26 8:00 AM;acc-x;Hi'],
      },
      { Summary: '', 'Issue key': 'APP-8' },
    );
    expect(skipped).toBe(1);
    expect(items).toEqual([
      {
        ref: '10007',
        projectKey: 'APP',
        projectName: 'Mobile app',
        number: 7,
        title: 'Login fails',
        body: 'h1. Steps',
        status: { name: 'Code Review', category: 'review' },
        priority: 1,
        assignee: 'Petr',
        creator: 'Jana',
        labels: ['Bug', 'ios', 'login', 'Auth'],
        release: '2.0',
        parentRef: '10001',
        dueOn: '2026-01-20',
        estimate: 5,
        createdAt: '2026-01-15T21:30:00.000Z',
        updatedAt: '2026-01-16T00:05:00.000Z',
        comments: [
          { author: 'Petr', body: 'Looking; it fails', createdAt: '2026-01-16T10:00:00.000Z' },
          { author: 'acc-x', body: 'Hi', createdAt: '2026-01-17T08:00:00.000Z' },
        ],
      },
    ]);
  });

  it.each([
    [{ Status: 'Backlog', 'Status Category': 'To Do' }, 'backlog'],
    [{ Status: 'Selected', 'Status Category': 'To Do' }, 'todo'],
    [{ Status: 'Doing', 'Status Category': 'In Progress' }, 'in_progress'],
    [{ Status: 'Done', 'Status Category': 'Done' }, 'done'],
    [{ Status: 'Done', 'Status Category': 'Done', Resolution: "Won't Do" }, 'cancelled'],
    [{ Status: 'Rejected', 'Status Category': 'Done' }, 'cancelled'],
    [{ Status: 'Closed' }, 'done'],
  ])('maps status %o to %s', (fields, category) => {
    const { items } = read({ Summary: 'x', 'Issue key': 'APP-1', ...fields });
    expect(items[0]!.status.category).toBe(category);
  });

  it('keeps plain issue types out of the labels', () => {
    const { items } = read({ Summary: 'x', 'Issue key': 'APP-1', 'Issue Type': 'Story' });
    expect(items[0]!.labels).toEqual([]);
    expect(items[0]!.ref).toBe('APP-1');
  });
});

describe('jiraDateTime', () => {
  it.each([
    ['15/Jan/26 9:30 AM', '2026-01-15T09:30:00.000Z'],
    ['15/Jan/26 12:10 PM', '2026-01-15T12:10:00.000Z'],
    ['01/Dec/2025', '2025-12-01T00:00:00.000Z'],
    ['2026-01-15T09:30:00.000+0100', '2026-01-15T08:30:00.000Z'],
    ['15/Foo/26 9:30 AM', undefined],
  ])('reads %s', (value, time) => {
    expect(jiraDateTime(value)).toBe(time);
  });
});
