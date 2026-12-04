import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { getRecord, putRecord, type Tables } from '../tables.ts';
import { projectEffects } from './projects.ts';

const context = {
  actorId: 'me',
  mutation: { issued_at: '2026-12-02T21:30:00.000Z' },
} as EffectContext;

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

  it('updateProject sets only the given fields and keeps the version', () => {
    const view: Tables = new Map();
    putRecord(view, 'project', {
      id: 'p1',
      key: 'WEB',
      name: 'Web',
      visibility: 'workspace',
      version: 4,
    });
    projectEffects.updateProject!(
      view,
      { project_id: 'p1', fields: { name: ' Website ' } },
      context,
    );
    expect(getRecord(view, 'project', 'p1')).toEqual({
      id: 'p1',
      key: 'WEB',
      name: 'Website',
      visibility: 'workspace',
      version: 4,
    });
    projectEffects.updateProject!(
      view,
      { project_id: 'p1', fields: { visibility: 'private' } },
      context,
    );
    expect(getRecord(view, 'project', 'p1')).toMatchObject({
      name: 'Website',
      visibility: 'private',
    });
  });

  it('updateProject sets the team, lead, description and features too', () => {
    const view: Tables = new Map();
    putRecord(view, 'project', { id: 'p1', name: 'Web', team_id: null, version: 1 });
    projectEffects.updateProject!(
      view,
      {
        project_id: 'p1',
        fields: {
          team_id: 't1',
          lead_actor_id: 'a1',
          description_md: 'The site',
          features: ['releases'],
        },
      },
      context,
    );
    expect(getRecord(view, 'project', 'p1')).toEqual({
      id: 'p1',
      name: 'Web',
      team_id: 't1',
      lead_actor_id: 'a1',
      description_md: 'The site',
      features: ['releases'],
      version: 1,
    });
    projectEffects.updateProject!(view, { project_id: 'p1', fields: { team_id: null } }, context);
    expect(getRecord(view, 'project', 'p1')?.team_id).toBeNull();
  });

  it('updateProject ignores fields the spec does not allow', () => {
    const view: Tables = new Map();
    putRecord(view, 'project', { id: 'p1', key: 'WEB', version: 1 });
    projectEffects.updateProject!(view, { project_id: 'p1', fields: { key: 'NEW' } }, context);
    expect(getRecord(view, 'project', 'p1')?.key).toBe('WEB');
  });

  it('archiveProject sets archived_at to the time the mutation was issued, once', () => {
    const view: Tables = new Map();
    putRecord(view, 'project', { id: 'p1', archived_at: null, version: 2 });
    projectEffects.archiveProject!(view, { project_id: 'p1' }, context);
    expect(getRecord(view, 'project', 'p1')).toEqual({
      id: 'p1',
      archived_at: '2026-12-02T21:30:00.000Z',
      version: 2,
    });
    putRecord(view, 'project', { id: 'p2', archived_at: '2026-01-01T00:00:00Z', version: 1 });
    projectEffects.archiveProject!(view, { project_id: 'p2' }, context);
    expect(getRecord(view, 'project', 'p2')?.archived_at).toBe('2026-01-01T00:00:00Z');
  });

  it('unarchiveProject clears archived_at', () => {
    const view: Tables = new Map();
    putRecord(view, 'project', { id: 'p1', archived_at: '2026-01-01T00:00:00Z', version: 2 });
    projectEffects.unarchiveProject!(view, { project_id: 'p1' }, context);
    expect(getRecord(view, 'project', 'p1')).toEqual({ id: 'p1', archived_at: null, version: 2 });
  });

  it('project effects do nothing for a missing project', () => {
    const view: Tables = new Map();
    for (const name of ['updateProject', 'archiveProject', 'unarchiveProject']) {
      projectEffects[name]!(view, { project_id: 'nope', fields: { name: 'X' } }, context);
    }
    expect(view.get('project')?.size ?? 0).toBe(0);
  });
});
