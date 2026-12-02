import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { projectEffects } from './projects.ts';

const context = { actorId: 'me', mutation: {} } as EffectContext;

describe('projectEffects', () => {
  it('createProject inserts the project with defaults and no statuses', () => {
    const view: Tables = new Map();
    projectEffects.createProject!(
      view,
      { project_id: 'p1', key: 'WEB', name: ' Website ' },
      context,
    );
    expect(getRecord(view, 'project', 'p1')).toEqual({
      id: 'p1',
      key: 'WEB',
      name: 'Website',
      visibility: 'workspace',
      archived_at: null,
      version: 1,
    });
    expect(view.get('status')).toBeUndefined();
  });

  it('createProject keeps an existing project', () => {
    const view: Tables = new Map();
    putRecord(view, 'project', { id: 'p1', key: 'WEB', name: 'Server copy', version: 3 });
    projectEffects.createProject!(view, { project_id: 'p1', key: 'WEB', name: 'Mine' }, context);
    expect(getRecord(view, 'project', 'p1')?.name).toBe('Server copy');
  });
});
