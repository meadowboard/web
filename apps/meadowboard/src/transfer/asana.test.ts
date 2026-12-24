import { describe, expect, it } from 'vite-plus/test';
import { isAsana, readAsana } from './asana.ts';

const now = '2026-12-24T00:00:00.000Z';
const project = { gid: 'p', name: 'Website' };
const section = (name: string) => [{ project, section: { gid: name, name } }];

describe('readAsana', () => {
  it('recognises an Asana export', () => {
    expect(isAsana({ data: [{ gid: '1', name: 'A' }] })).toBe(true);
    expect(isAsana({ data: [] })).toBe(false);
    expect(isAsana({ data: [{ name: 'A' }] })).toBe(false);
    expect(isAsana({ cards: [], lists: [] })).toBe(false);
  });

  it('reads tasks, sections, subtasks, tags, people, dates and priority', () => {
    const { items, skipped, statuses } = readAsana(
      {
        data: [
          {
            gid: '20',
            name: 'Write copy',
            notes: 'For the home page',
            created_at: '2026-01-05T09:00:00.000Z',
            modified_at: '2026-01-06T09:00:00.000Z',
            assignee: { gid: 'u1', name: 'Ada Lovelace' },
            tags: [{ gid: 't1', name: 'content' }],
            start_on: '2026-02-01',
            due_on: '2026-02-10',
            custom_fields: [{ name: 'Priority', enum_value: { name: 'High' } }],
            memberships: section('In progress'),
            subtasks: [
              { gid: '21', name: 'Draft', created_at: '2026-01-07T09:00:00.000Z', completed: true },
            ],
          },
          {
            gid: '10',
            name: 'Pick fonts',
            created_at: '2026-01-01T09:00:00.000Z',
            due_at: '2026-03-01T15:00:00.000Z',
            memberships: section('Backlog'),
          },
          { gid: '30', name: 'Ideas:', resource_subtype: 'section' },
          { gid: '31', name: '  ' },
        ],
      },
      { now, projectName: 'export' },
    );
    expect(skipped).toBe(2);
    expect(statuses).toEqual({
      WEBSITE: [
        { name: 'In progress', category: 'in_progress' },
        { name: 'Backlog', category: 'backlog' },
      ],
    });
    expect(items).toEqual([
      {
        ref: '20',
        projectKey: 'WEBSITE',
        projectName: 'Website',
        number: 2,
        title: 'Write copy',
        body: 'For the home page',
        status: { name: 'In progress', category: 'in_progress' },
        priority: 2,
        assignee: 'Ada Lovelace',
        labels: ['content'],
        parentRef: undefined,
        startOn: '2026-02-01',
        dueOn: '2026-02-10',
        createdAt: '2026-01-05T09:00:00.000Z',
        updatedAt: '2026-01-06T09:00:00.000Z',
        comments: [],
      },
      expect.objectContaining({
        ref: '21',
        number: 3,
        parentRef: '20',
        // A completed subtask in an open section gets the project's done status.
        status: { name: '', category: 'done' },
      }),
      expect.objectContaining({
        ref: '10',
        number: 1,
        dueOn: '2026-03-01',
        priority: 0,
        status: { name: 'Backlog', category: 'backlog' },
      }),
    ]);
  });

  it('keeps a completed task in a done section, and puts an open one there back to do', () => {
    const { items } = readAsana(
      {
        data: [
          { gid: '1', name: 'Shipped', completed: true, memberships: section('Done') },
          { gid: '2', name: 'Reopened', completed: false, memberships: section('Done') },
          { gid: '3', name: 'Loose' },
        ],
      },
      { now, projectName: 'Fallback name' },
    );
    expect(items.map((i) => i.status)).toEqual([
      { name: 'Done', category: 'done' },
      { name: '', category: 'todo' },
      { name: '', category: 'todo' },
    ]);
  });

  it('moves tasks to the first section of the right kind when there is one', () => {
    const { items } = readAsana(
      {
        data: [
          { gid: '1', name: 'Finished early', completed: true, memberships: section('Ideas') },
          { gid: '2', name: 'Reopened', memberships: section('Shipped') },
          { gid: '3', name: 'Next up', memberships: section('Up next') },
        ],
      },
      { now, projectName: 'x' },
    );
    expect(items.map((i) => i.status.name)).toEqual(['Shipped', 'Up next', 'Up next']);
  });

  it('names the project after the file when no task names it', () => {
    const { items } = readAsana(
      { data: [{ gid: '1', name: 'A' }] },
      { now, projectName: 'Q1 goals' },
    );
    expect(items[0]).toMatchObject({ projectKey: 'Q1GOALS', projectName: 'Q1 goals' });
  });
});
