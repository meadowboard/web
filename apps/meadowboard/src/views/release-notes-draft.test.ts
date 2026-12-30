import { describe, expect, it } from 'vite-plus/test';
import type { Item, Project, Release, Status } from '../workspace/index.ts';
import { draftReleaseNotes } from './release-notes-draft.ts';

const project = { id: 'p1', key: 'APP' } as Project;
const release = { id: 'r1', project_id: 'p1' } as Release;
const statuses = [
  { id: 'todo', category: 'todo' },
  { id: 'done', category: 'done' },
  { id: 'gone', category: 'cancelled' },
] as Status[];
const item = (id: string, extra: Partial<Item>): Item =>
  ({
    id,
    project_id: 'p1',
    title: `Item ${id}`,
    release_id: 'r1',
    status_id: 'done',
    status_changed_at: '2026-12-01T00:00:00Z',
    version: 1,
    ...extra,
  }) as Item;

describe('draftReleaseNotes', () => {
  it('lists the finished items of the release, in the order they were finished', () => {
    const items = [
      item('a', { number: 3, status_changed_at: '2026-12-05T00:00:00Z' }),
      item('b', { number: 1 }),
      item('c', { number: 2, status_id: 'todo' }),
      item('d', { number: 4, status_id: 'gone' }),
      item('e', { number: 5, release_id: 'r2' }),
      item('f', { number: 6, archived_at: '2026-12-02T00:00:00Z' }),
      item('g', { number: null }),
    ];
    expect(draftReleaseNotes({ project, release, items, statuses })).toBe(
      ['- Item g', '- Item b (APP-1)', '- Item a (APP-3)'].join('\n'),
    );
  });

  it('is empty when nothing of the release is finished', () => {
    expect(
      draftReleaseNotes({ project, release, items: [item('a', { status_id: 'todo' })], statuses }),
    ).toBe('');
  });
});
