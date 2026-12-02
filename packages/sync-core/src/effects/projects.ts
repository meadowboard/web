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
};
