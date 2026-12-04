import type { OptimisticEffect } from '../engine.ts';
import { getRecord, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the project mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 */
export const projectEffects: Record<string, OptimisticEffect> = {
  // The default statuses arrive with project.created; until then the project has none.
  createProject(view, args) {
    const id = String(args.project_id);
    if (getRecord(view, 'project', id)) return;
    putRecord(view, 'project', {
      id,
      key: args.key,
      name: typeof args.name === 'string' ? args.name.trim() : '',
      visibility: args.visibility ?? 'workspace',
      archived_at: null,
      version: 1,
    });
  },

  updateProject(view, args) {
    const project = getRecord(view, 'project', String(args.project_id));
    if (!project) return;
    const fields = (args.fields ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = {};
    if ('name' in fields) {
      change.name = typeof fields.name === 'string' ? fields.name.trim() : fields.name;
    }
    for (const name of ['visibility', 'description_md', 'lead_actor_id', 'team_id', 'features']) {
      if (name in fields) change[name] = fields[name];
    }
    putRecord(view, 'project', { ...project, ...change });
  },

  // "The local time" is when the mutation was issued, so replays give the same result.
  archiveProject(view, args, { mutation }) {
    const project = getRecord(view, 'project', String(args.project_id));
    if (!project || project.archived_at) return;
    putRecord(view, 'project', { ...project, archived_at: mutation.issued_at });
  },

  unarchiveProject(view, args) {
    const project = getRecord(view, 'project', String(args.project_id));
    if (project) putRecord(view, 'project', { ...project, archived_at: null });
  },
};
