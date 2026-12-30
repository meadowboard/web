import { describe, expect, it } from 'vite-plus/test';
import { readTable } from './csv.ts';
import { isLinear } from './linear.ts';
import { isSpreadsheet, readSpreadsheet } from './spreadsheet.ts';

const NOW = '2026-12-31T00:00:00.000Z';

const FILE = [
  'Task,Notes,Stage,Priority,Tags,Owner,Deadline,Start date,Points,Created,Reporter',
  'Write the about page,"Short, warm.",Ideas,High,"Copy; Web, Copy",Petr Novák,2026-01-10,2026-01-02,2.6,2026-01-01 08:00,Ann',
  'Fix the footer,,Doing,P0,,,,,,,Bo',
  ',no title,,,,,,,,,',
  'Ship it,,Done,0,,,2026-01-05,2026-01-09,x,,',
  'Plan the launch,,,whenever,,,,,,,',
].join('\n');

describe('spreadsheet import', () => {
  it('recognises a CSV with a title column, whatever its case', () => {
    expect(isSpreadsheet(readTable(FILE))).toBe(true);
    expect(isSpreadsheet(readTable('TITLE\nA\n'))).toBe(true);
    expect(isSpreadsheet(readTable('Key,Status\nA-1,Done\n'))).toBe(false);
  });

  it('turns each row into an item of one project named after the file', () => {
    const table = readTable(FILE);
    expect(isLinear(table)).toBe(false);
    const { items, skipped, statuses } = readSpreadsheet(table, {
      now: NOW,
      projectName: 'Website',
    });
    expect(skipped).toBe(1);
    expect(statuses).toEqual({
      WEBSITE: [
        { name: 'Ideas', category: 'backlog' },
        { name: 'Doing', category: 'in_progress' },
        { name: 'Done', category: 'done' },
      ],
    });
    expect(items.map((i) => [i.number, i.title, i.status.name, i.priority])).toEqual([
      [1, 'Write the about page', 'Ideas', 2],
      [2, 'Fix the footer', 'Doing', 1],
      [3, 'Ship it', 'Done', 0],
      [4, 'Plan the launch', '', 0],
    ]);
    expect(items[0]).toMatchObject({
      ref: '2',
      projectKey: 'WEBSITE',
      projectName: 'Website',
      body: 'Short, warm.',
      labels: ['Copy', 'Web'],
      assignee: 'Petr Novák',
      startOn: '2026-01-02',
      dueOn: '2026-01-10',
      estimate: 3,
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    });
    expect(items[1]).toMatchObject({ assignee: undefined, labels: [], createdAt: NOW });
    // A start after the due date is dropped, and an estimate that isn't a number is left out.
    expect(items[2]).toMatchObject({
      startOn: undefined,
      dueOn: '2026-01-05',
      estimate: undefined,
    });
    expect(items[3]!.status).toEqual({ name: '', category: 'todo' });
  });

  it('reads a ClickUp export and takes the first of several assignees', () => {
    const table = readTable(
      [
        'Task ID,Task Name,Task Content,Status,Date Created,Priority,Assignees,Tags',
        '86abc,Renew domain,Before March.,to do,2026-02-01T09:00:00Z,urgent,"Petr, Ann",ops',
      ].join('\n'),
    );
    expect(isSpreadsheet(table)).toBe(true);
    const { items } = readSpreadsheet(table, { now: NOW, projectName: 'Ops' });
    expect(items[0]).toMatchObject({
      title: 'Renew domain',
      body: 'Before March.',
      status: { name: 'to do', category: 'todo' },
      priority: 1,
      assignee: 'Petr',
      labels: ['ops'],
      createdAt: '2026-02-01T09:00:00.000Z',
    });
  });

  it('falls back to a generic key when the file name makes none', () => {
    const { items } = readSpreadsheet(readTable('Title\nA\n'), { now: NOW, projectName: '2026' });
    expect(items[0]).toMatchObject({ projectKey: 'IMPORT', projectName: '2026' });
  });
});
