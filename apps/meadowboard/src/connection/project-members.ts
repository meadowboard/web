import { submitDirect } from './direct.ts';
import { readAll } from './members.ts';

/**
 * The members of a project (specs/permissions.md). Membership is not synced, so it is read from
 * `listActors` with the `project` filter and changed with mutations the server answers at once.
 */
export interface ProjectMember {
  id: string;
  kind: 'human' | 'agent' | 'app';
  display_name: string;
}

export const listProjectMembers = (projectId: string, fetchFn: typeof fetch = fetch) =>
  readAll<ProjectMember>('/actors', 'actors', fetchFn, { project: projectId });

export const submitProjectMember = (
  name: 'addProjectMember' | 'removeProjectMember',
  projectId: string,
  actorId: string,
  fetchFn: typeof fetch = fetch,
) => submitDirect(name, { project_id: projectId, actor_id: actorId }, fetchFn);
