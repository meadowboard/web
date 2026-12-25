import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, listRecords, putRecord, type Tables } from '../tables.ts';
import { statusEffects } from './statuses.ts';

const context = { actorId: 'me', mutation: {} } as EffectContext;

/** A project with statuses a (todo, 0), b (todo, 10), c (done, 20). Gaps are allowed. */
function view(): Tables {
  const tables: Tables = new Map();
  for (const [id, category, position] of [
    ['a', 'todo', 0],
    ['b', 'todo', 10],
    ['c', 'done', 20],
  ] as const) {
    putRecord(tables, 'status', {
      id,
      project_id: 'p1',
      name_key: `status.${category}`,
      name: null,
      category,
      position,
      version: 2,
    });
  }
  putRecord(tables, 'status', {
    id: 'x',
    project_id: 'p2',
    category: 'todo',
    position: 0,
    version: 1,
  });
  return tables;
}

const order = (tables: Tables, projectId = 'p1') =>
  listRecords(tables, 'status')
    .filter((s) => s.project_id === projectId)
    .toSorted((l, r) => Number(l.position) - Number(r.position))
    .map((s) => s.id);

describe('statusEffects', () => {
  it.each([
    ['last when after_status_id is omitted', undefined, ['a', 'b', 'c', 'n']],
    ['first when after_status_id is null', null, ['n', 'a', 'b', 'c']],
    ['after the given status', 'a', ['a', 'n', 'b', 'c']],
  ])('createStatus inserts the status %s', (_, after, expected) => {
    const tables = view();
    statusEffects.createStatus!(
      tables,
      {
        status_id: 'n',
        project_id: 'p1',
        name: ' Review ',
        category: 'in_progress',
        ...(after === undefined ? {} : { after_status_id: after }),
      },
      context,
    );
    expect(order(tables)).toEqual(expected);
    expect(getRecord(tables, 'status', 'n')).toMatchObject({
      project_id: 'p1',
      name_key: null,
      name: 'Review',
      category: 'in_progress',
      wip_limit: null,
      version: 1,
    });
    expect(order(tables, 'p2')).toEqual(['x']);
    expect(getRecord(tables, 'status', 'a')?.version).toBe(2);
  });

  it('createStatus sets the limit when given', () => {
    const tables = view();
    statusEffects.createStatus!(
      tables,
      { status_id: 'n', project_id: 'p1', name: 'Review', category: 'review', wip_limit: 3 },
      context,
    );
    expect(getRecord(tables, 'status', 'n')?.wip_limit).toBe(3);
  });

  it('updateStatus sets and clears the limit', () => {
    const tables = view();
    statusEffects.updateStatus!(tables, { status_id: 'b', fields: { wip_limit: 4 } }, context);
    expect(getRecord(tables, 'status', 'b')).toMatchObject({ wip_limit: 4, category: 'todo' });
    statusEffects.updateStatus!(tables, { status_id: 'b', fields: { wip_limit: null } }, context);
    expect(getRecord(tables, 'status', 'b')?.wip_limit).toBeNull();
  });

  it('createStatus keeps an existing status', () => {
    const tables = view();
    statusEffects.createStatus!(
      tables,
      { status_id: 'a', project_id: 'p1', name: 'Other', category: 'done' },
      context,
    );
    expect(getRecord(tables, 'status', 'a')).toMatchObject({ name: null, category: 'todo' });
  });

  it('updateStatus sets the name and category without touching the version', () => {
    const tables = view();
    statusEffects.updateStatus!(
      tables,
      { status_id: 'b', fields: { name: ' Ready ', category: 'backlog' } },
      context,
    );
    expect(getRecord(tables, 'status', 'b')).toMatchObject({
      name: 'Ready',
      category: 'backlog',
      position: 10,
      version: 2,
    });
  });

  it.each([
    ['first', null, ['c', 'a', 'b']],
    ['after another status', 'a', ['a', 'c', 'b']],
  ])('updateStatus moves a status %s', (_, after, expected) => {
    const tables = view();
    statusEffects.updateStatus!(
      tables,
      { status_id: 'c', fields: { after_status_id: after } },
      context,
    );
    expect(order(tables)).toEqual(expected);
  });

  it('deleteStatus moves its items to the first other status of its category by default', () => {
    const tables = view();
    putRecord(tables, 'item', { id: 'i1', status_id: 'a', version: 4 });
    putRecord(tables, 'item', { id: 'i2', status_id: 'c', version: 1 });
    statusEffects.deleteStatus!(tables, { status_id: 'a' }, context);
    expect(getRecord(tables, 'status', 'a')).toBeUndefined();
    expect(getRecord(tables, 'item', 'i1')).toEqual({ id: 'i1', status_id: 'b', version: 4 });
    expect(getRecord(tables, 'item', 'i2')?.status_id).toBe('c');
  });

  it('deleteStatus moves its items to the given replacement', () => {
    const tables = view();
    putRecord(tables, 'item', { id: 'i1', status_id: 'b', version: 4 });
    statusEffects.deleteStatus!(tables, { status_id: 'b', replacement_status_id: 'c' }, context);
    expect(getRecord(tables, 'item', 'i1')?.status_id).toBe('c');
    expect(order(tables)).toEqual(['a', 'c']);
  });

  it('deleteStatus leaves the view alone when no replacement exists', () => {
    const tables = view();
    putRecord(tables, 'item', { id: 'i1', status_id: 'c', version: 1 });
    statusEffects.deleteStatus!(tables, { status_id: 'c' }, context);
    expect(order(tables)).toEqual(['a', 'b', 'c']);
    expect(getRecord(tables, 'item', 'i1')?.status_id).toBe('c');
  });

  it('status effects do nothing for a missing status', () => {
    const tables = view();
    statusEffects.updateStatus!(tables, { status_id: 'nope', fields: { name: 'X' } }, context);
    statusEffects.deleteStatus!(tables, { status_id: 'nope' }, context);
    expect(order(tables)).toEqual(['a', 'b', 'c']);
  });
});
