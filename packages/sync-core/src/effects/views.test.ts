import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, type Tables } from '../tables.ts';
import { viewEffects } from './views.ts';

const context = {
  actorId: 'me',
  mutation: { issued_at: '2026-12-04T10:00:00.000Z' },
} as EffectContext;

describe('viewEffects', () => {
  it('createView inserts the view with the defaults of createView', () => {
    const view: Tables = new Map();
    viewEffects.createView!(
      view,
      { view_id: 'v1', scope: { kind: 'workspace' }, name: ' Mine ' },
      context,
    );
    expect(getRecord(view, 'view', 'v1')).toEqual({
      id: 'v1',
      name: 'Mine',
      description: '',
      scope: { kind: 'workspace', id: null },
      owner_actor_id: 'me',
      shared: false,
      layout: 'list',
      filter: { all: [] },
      group_by: null,
      sub_group_by: null,
      order_by: { field: 'rank', direction: 'asc' },
      properties: ['key', 'status', 'priority', 'assignee'],
      version: 1,
      created_at: '2026-12-04T10:00:00.000Z',
      updated_at: '2026-12-04T10:00:00.000Z',
    });
  });

  it('createView keeps the given fields', () => {
    const view: Tables = new Map();
    viewEffects.createView!(
      view,
      {
        view_id: 'v1',
        scope: { kind: 'project', id: 'p1' },
        name: 'Board',
        shared: true,
        layout: 'board',
        group_by: 'status',
        order_by: { field: 'priority' },
        properties: ['key'],
      },
      context,
    );
    expect(getRecord(view, 'view', 'v1')).toMatchObject({
      scope: { kind: 'project', id: 'p1' },
      shared: true,
      layout: 'board',
      group_by: 'status',
      order_by: { field: 'priority', direction: 'asc' },
      properties: ['key'],
    });
  });

  it('createView and updateView trim the description, and an empty one clears it', () => {
    const view: Tables = new Map();
    viewEffects.createView!(
      view,
      { view_id: 'v1', scope: { kind: 'workspace' }, name: 'Mine', description: ' Bugs to fix ' },
      context,
    );
    expect(getRecord(view, 'view', 'v1')).toMatchObject({ description: 'Bugs to fix' });
    viewEffects.updateView!(view, { view_id: 'v1', fields: { description: ' Triage ' } }, context);
    expect(getRecord(view, 'view', 'v1')).toMatchObject({ description: 'Triage' });
    viewEffects.updateView!(view, { view_id: 'v1', fields: { description: '' } }, context);
    expect(getRecord(view, 'view', 'v1')).toMatchObject({ description: '', name: 'Mine' });
  });

  it('updateView sets only the given fields and deleteView removes it', () => {
    const view: Tables = new Map();
    viewEffects.createView!(
      view,
      { view_id: 'v1', scope: { kind: 'workspace' }, name: 'A' },
      context,
    );
    viewEffects.updateView!(
      view,
      {
        view_id: 'v1',
        fields: {
          layout: 'table',
          order_by: { field: 'due_on', direction: 'desc' },
          owner_actor_id: 'x',
        },
      },
      context,
    );
    expect(getRecord(view, 'view', 'v1')).toMatchObject({
      name: 'A',
      layout: 'table',
      order_by: { field: 'due_on', direction: 'desc' },
      owner_actor_id: 'me',
      version: 1,
    });
    viewEffects.deleteView!(view, { view_id: 'v1' }, context);
    expect(getRecord(view, 'view', 'v1')).toBeUndefined();
    viewEffects.updateView!(view, { view_id: 'v1', fields: { name: 'B' } }, context);
    expect(view.get('view')?.size ?? 0).toBe(0);
  });
});
