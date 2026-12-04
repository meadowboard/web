import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { releaseEffects } from './releases.ts';

const context = {
  actorId: 'me',
  mutation: { issued_at: '2026-12-04T10:00:00.000Z' },
} as EffectContext;

function viewWithRelease(): Tables {
  const view: Tables = new Map();
  putRecord(view, 'release', {
    id: 'r1',
    project_id: 'p1',
    name: '1.0',
    description_md: '',
    starts_on: null,
    target_on: '2026-12-20',
    released_at: null,
    version: 4,
  });
  putRecord(view, 'status', { id: 's-todo', category: 'todo' });
  putRecord(view, 'status', { id: 's-done', category: 'done' });
  putRecord(view, 'status', { id: 's-cancelled', category: 'cancelled' });
  putRecord(view, 'item', { id: 'i1', release_id: 'r1', status_id: 's-todo', version: 2 });
  putRecord(view, 'item', { id: 'i2', release_id: 'r1', status_id: 's-done', version: 3 });
  putRecord(view, 'item', { id: 'i3', release_id: 'r1', status_id: 's-cancelled', version: 1 });
  putRecord(view, 'item', { id: 'i4', release_id: 'r2', status_id: 's-todo', version: 1 });
  return view;
}

describe('releaseEffects', () => {
  it('createRelease inserts the release with defaults', () => {
    const view: Tables = new Map();
    releaseEffects.createRelease!(
      view,
      { release_id: 'r1', project_id: 'p1', name: ' 1.0 ' },
      context,
    );
    expect(getRecord(view, 'release', 'r1')).toEqual({
      id: 'r1',
      project_id: 'p1',
      name: '1.0',
      description_md: '',
      starts_on: null,
      target_on: null,
      released_at: null,
      version: 1,
    });
  });

  it('createRelease keeps an existing release', () => {
    const view = viewWithRelease();
    releaseEffects.createRelease!(
      view,
      { release_id: 'r1', project_id: 'p1', name: 'Other' },
      context,
    );
    expect(getRecord(view, 'release', 'r1')).toMatchObject({ name: '1.0', version: 4 });
  });

  it('updateRelease sets only the given fields and clears dates with null', () => {
    const view = viewWithRelease();
    releaseEffects.updateRelease!(
      view,
      { release_id: 'r1', fields: { name: ' 1.1 ', target_on: null, version: 9 } },
      context,
    );
    expect(getRecord(view, 'release', 'r1')).toMatchObject({
      name: '1.1',
      target_on: null,
      version: 4,
    });
  });

  it('shipRelease marks the release released and leaves items when not asked to move them', () => {
    const view = viewWithRelease();
    releaseEffects.shipRelease!(view, { release_id: 'r1' }, context);
    expect(getRecord(view, 'release', 'r1')).toMatchObject({
      released_at: '2026-12-04T10:00:00.000Z',
      version: 4,
    });
    expect(getRecord(view, 'item', 'i1')?.release_id).toBe('r1');
  });

  it('shipRelease moves only unfinished items', () => {
    const view = viewWithRelease();
    releaseEffects.shipRelease!(view, { release_id: 'r1', move_unfinished_to: 'r2' }, context);
    expect(getRecord(view, 'item', 'i1')).toEqual({
      id: 'i1',
      release_id: 'r2',
      status_id: 's-todo',
      version: 2,
    });
    expect(getRecord(view, 'item', 'i2')?.release_id).toBe('r1');
    expect(getRecord(view, 'item', 'i3')?.release_id).toBe('r1');
  });

  it('shipRelease with null takes unfinished items out of any release', () => {
    const view = viewWithRelease();
    releaseEffects.shipRelease!(view, { release_id: 'r1', move_unfinished_to: null }, context);
    expect(getRecord(view, 'item', 'i1')?.release_id).toBeNull();
    expect(getRecord(view, 'item', 'i4')?.release_id).toBe('r2');
  });

  it('reopenRelease clears released_at', () => {
    const view = viewWithRelease();
    releaseEffects.shipRelease!(view, { release_id: 'r1' }, context);
    releaseEffects.reopenRelease!(view, { release_id: 'r1' }, context);
    expect(getRecord(view, 'release', 'r1')?.released_at).toBeNull();
  });

  it('deleteRelease removes it from every local item without changing versions', () => {
    const view = viewWithRelease();
    releaseEffects.deleteRelease!(view, { release_id: 'r1' }, context);
    expect(getRecord(view, 'release', 'r1')).toBeUndefined();
    expect(getRecord(view, 'item', 'i2')).toEqual({
      id: 'i2',
      release_id: null,
      status_id: 's-done',
      version: 3,
    });
    expect(getRecord(view, 'item', 'i4')?.release_id).toBe('r2');
  });

  it('release effects do nothing for a missing release', () => {
    const view: Tables = new Map();
    putRecord(view, 'item', { id: 'i1', release_id: 'r1', version: 1 });
    releaseEffects.updateRelease!(view, { release_id: 'r1', fields: { name: 'X' } }, context);
    releaseEffects.shipRelease!(view, { release_id: 'r1', move_unfinished_to: null }, context);
    releaseEffects.reopenRelease!(view, { release_id: 'r1' }, context);
    releaseEffects.deleteRelease!(view, { release_id: 'r1' }, context);
    expect(view.get('release')?.size ?? 0).toBe(0);
    expect(getRecord(view, 'item', 'i1')?.release_id).toBe('r1');
  });
});
