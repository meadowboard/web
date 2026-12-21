import type { OptimisticEffect } from '../engine.ts';
import { getRecord, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the project mutations, each exactly as its mutation spec describes
 * under "Optimistic client effect". Effects never change `version`.
 */
/** The fields of updateProject besides `name`, set as given. */
const PROJECT_FIELDS = [
  'visibility',
  'icon',
  'starts_on',
  'target_on',
  'state',
  'estimate_scale',
  'description_md',
  'lead_actor_id',
  'team_id',
  'features',
  'method',
] as const;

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
      icon: args.icon ?? null,
      starts_on: args.starts_on ?? null,
      target_on: args.target_on ?? null,
      state: args.state ?? 'active',
      estimate_scale: args.estimate_scale ?? 'points',
      description_md: args.description_md ?? '',
      lead_actor_id: args.lead_actor_id ?? null,
      team_id: args.team_id ?? null,
      // Each method turns on its own features (specs/data-model.md, methods).
      method: args.method ?? 'relay',
      features:
        args.features ?? ((args.method ?? 'relay') === 'scrum' ? ['cycles', 'estimates'] : []),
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
    for (const name of PROJECT_FIELDS) {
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
