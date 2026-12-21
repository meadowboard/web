import type { RouteLocationRaw } from 'vue-router';
import { projectMethod, type Project } from '../workspace/index.ts';

/**
 * Where a project opens: a Relay project opens on its queues, the work that waits for people;
 * Kanban and Scrum projects open on their list.
 */
export function projectHome(
  project: Pick<Project, 'key' | 'method' | 'features'>,
): RouteLocationRaw {
  return {
    name: projectMethod(project) === 'relay' ? 'queues' : 'project',
    params: { projectKey: project.key },
  };
}
