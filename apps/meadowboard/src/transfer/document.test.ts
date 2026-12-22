import { describe, expect, it } from 'vite-plus/test';
import {
  buildDocument,
  dateOnly,
  dateTime,
  projectKey,
  rankAt,
  type SourceItem,
} from './document.ts';

const item = (fields: Partial<SourceItem>): SourceItem => ({
  ref: 'ENG-1',
  projectKey: 'ENG',
  projectName: 'Engineering',
  number: 1,
  title: 'One',
  body: '',
  status: { name: 'Todo', category: 'todo' },
  priority: 0,
  labels: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  comments: [],
  ...fields,
});

function build(items: SourceItem[], keys?: Record<string, string>) {
  let n = 0;
  return buildDocument(items, {
    members: [
      { id: 'me', kind: 'human', display_name: 'Jana', email: 'jana@example.com' },
      { id: 'bot', kind: 'agent', display_name: 'Petr' },
    ],
    importer: { id: 'me', kind: 'human', display_name: 'Jana' },
    keys,
    now: '2026-12-23T00:00:00.000Z',
    newId: () => `id${++n}`,
  });
}

describe('buildDocument', () => {
  it('writes one project per source project with its statuses in workflow order', () => {
    const doc = build(
      [
        item({ ref: 'ENG-2', number: 2, status: { name: 'Done', category: 'done' } }),
        item({ ref: 'ENG-1', number: 1, status: { name: 'Backlog', category: 'backlog' } }),
        item({ ref: 'OPS-1', projectKey: 'OPS', projectName: 'Ops', number: 1 }),
      ],
      { ENG: 'CORE' },
    );
    expect(doc.projects.map((p) => [p.key, p.name, p.method])).toEqual([
      ['CORE', 'Engineering', 'kanban'],
      ['OPS', 'Ops', 'kanban'],
    ]);
    const eng = doc.projects[0]!.id;
    // The categories the source didn't use get a default status, so each one has a status.
    expect(
      doc.statuses
        .filter((s) => s.project_id === eng)
        .map((s) => [s.name ?? s.name_key, s.category, s.position]),
    ).toEqual([
      ['Backlog', 'backlog', 0],
      ['status.todo', 'todo', 1],
      ['status.in_progress', 'in_progress', 2],
      ['Done', 'done', 3],
      ['status.cancelled', 'cancelled', 4],
    ]);
    expect(doc.items.map((i) => [i.number, i.rank])).toEqual([
      [1, 'c000'],
      [2, 'c001'],
      [1, 'c002'],
    ]);
  });

  it('matches people by name or email, and keeps everyone else as a name without access', () => {
    const doc = build([
      item({
        creator: 'JANA@example.com',
        assignee: 'Petr',
        comments: [{ author: 'Ola', body: 'Hi', createdAt: '2026-01-02T00:00:00.000Z' }],
      }),
    ]);
    const [it] = doc.items;
    expect(it!.created_by_actor_id).toBe('me');
    // Only people are matched: the agent called Petr isn't this Petr.
    const petr = doc.actors.find((a) => a.id === it!.assignee_actor_id)!;
    expect(petr).toMatchObject({ kind: 'human', display_name: 'Petr', status: 'disabled' });
    expect(doc.comments[0]!.author_actor_id).not.toBe('me');
    expect(doc.actors.map((a) => a.display_name).sort()).toEqual(['Jana', 'Ola', 'Petr']);
  });

  it('shares labels, cycles and releases within a project and turns on their features', () => {
    const cycle = { key: '1', name: 'Cycle 1', startsOn: '2026-01-01', endsOn: '2026-01-14' };
    const doc = build([
      item({ labels: ['bug', 'Bug '], cycle, release: 'Beta', estimate: 3 }),
      item({ ref: 'ENG-2', number: 2, labels: ['bug'], cycle, release: 'beta' }),
    ]);
    expect(doc.labels).toHaveLength(1);
    expect(doc.cycles).toHaveLength(1);
    expect(doc.releases).toHaveLength(1);
    expect(doc.items[0]!.label_ids).toEqual(doc.items[1]!.label_ids);
    expect(doc.projects[0]).toMatchObject({
      features: ['cycles', 'releases', 'estimates'],
      method: 'scrum',
    });
  });

  it('keeps a parent in the same project only', () => {
    const doc = build([
      item({ ref: 'ENG-1' }),
      item({ ref: 'ENG-2', number: 2, parentRef: 'ENG-1' }),
      item({ ref: 'OPS-1', projectKey: 'OPS', parentRef: 'ENG-1' }),
      item({ ref: 'ENG-3', number: 3, parentRef: 'ENG-99' }),
    ]);
    const parents = doc.items.map((i) => i.parent_item_id);
    expect(parents).toEqual([null, doc.items[0]!.id, null, null]);
  });
});

describe('helpers', () => {
  it.each([
    ['eng', 'ENG'],
    ['Web-App', 'WEBAPP'],
    ['1ab', 'AB'],
    ['x', undefined],
    ['ABCDEFGHIJKL', 'ABCDEFGHIJ'],
  ])('projectKey(%s) is %s', (source, key) => {
    expect(projectKey(source)).toBe(key);
  });

  it('ranks in order', () => {
    const ranks = [0, 1, 61, 62, 3843, 238327].map(rankAt);
    expect(ranks).toEqual(['c000', 'c001', 'c00z', 'c010', 'c0zz', 'czzz']);
    expect([...ranks].sort()).toEqual(ranks);
  });

  it.each([
    ['2026-01-05', '2026-01-05'],
    ['2026-01-05T23:00:00.000Z', '2026-01-05'],
    ['nonsense', undefined],
  ])('dateOnly(%s) is %s', (value, date) => {
    expect(dateOnly(value)).toBe(date);
  });

  it.each([
    ['2026-01-05T10:00:00Z', '2026-01-05T10:00:00.000Z'],
    ['2026-01-05 10:00:00.5 +0100', '2026-01-05T09:00:00.500Z'],
    ['2026-01-05 10:00 UTC', '2026-01-05T10:00:00.000Z'],
    ['', undefined],
    ['nonsense', undefined],
  ])('dateTime(%s) is %s', (value, time) => {
    expect(dateTime(value)).toBe(time);
  });
});
