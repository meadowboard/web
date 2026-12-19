import { computed, ref, watch, type ComputedRef } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import { RECENT_KEY } from './personal-storage.ts';
import { useRecords, type Item, type Project } from './workspace/index.ts';

/**
 * What the person opened lately: items and project views, newest first. It is kept on this
 * device only. Opening something is not a change to the workspace, so it is not synced as an
 * audited write; it serves quick access, as the browser history does.
 */
export interface RecentVisit {
  /** `item:<id>`, or `list:`, `board:` or `backlog:` and a project id. */
  key: string;
  /** When it was opened, in milliseconds since the epoch. */
  at: number;
}

/** The project views that are remembered, by their route names' meaning. */
export type ProjectViewKind = 'list' | 'board' | 'backlog';
const VIEW_OF_ROUTE: Record<string, ProjectViewKind> = {
  project: 'list',
  board: 'board',
  backlog: 'backlog',
};

export type RecentTarget =
  | { key: string; at: number; kind: 'item'; item: Item; project: Project }
  | { key: string; at: number; kind: ProjectViewKind; project: Project };

const STORAGE_KEY = RECENT_KEY;
/** How many visits are kept. Older ones drop off. */
export const RECENT_KEPT = 20;

function load(): RecentVisit[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (visit): visit is RecentVisit =>
        typeof visit?.key === 'string' && typeof visit?.at === 'number',
    );
  } catch {
    return [];
  }
}

const visits = ref<RecentVisit[]>(load());
watch(
  visits,
  (value) => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // Storage can be full or blocked (private browsing); recents then last for the session.
    }
  },
  { deep: true },
);

/** Puts a visit first, replacing an earlier visit to the same thing. */
export function recordVisit(key: string, at = Date.now()): void {
  visits.value = [{ key, at }, ...visits.value.filter((visit) => visit.key !== key)].slice(
    0,
    RECENT_KEPT,
  );
}

/** Forgets every visit. For tests. */
export function clearRecent(): void {
  visits.value = [];
}

/** Records visits to items and project views as the route changes. Call once, in the shell. */
export function trackRecent(route: RouteLocationNormalizedLoaded): void {
  const projects = useRecords<Project>('project');
  watch(
    () => [route.name, route.params.projectKey, route.params.itemId, projects.value] as const,
    ([name, projectKey, itemId]) => {
      if (name === 'item' && typeof itemId === 'string') recordVisit(`item:${itemId}`);
      else if (typeof name === 'string' && VIEW_OF_ROUTE[name] && typeof projectKey === 'string') {
        const project = projects.value.find((candidate) => candidate.key === projectKey);
        if (project) recordVisit(`${VIEW_OF_ROUTE[name]}:${project.id}`);
      }
    },
    { immediate: true },
  );
}

/**
 * The latest visits that still resolve to something the person can open: deleted items and
 * archived or unknown projects are left out.
 */
export function useRecent(limit: number): ComputedRef<RecentTarget[]> {
  const projects = useRecords<Project>('project');
  const items = useRecords<Item>('item');
  return computed(() => {
    const projectById = new Map(
      projects.value.filter((project) => !project.archived_at).map((p) => [p.id, p]),
    );
    const itemById = new Map(items.value.map((item) => [item.id, item]));
    const result: RecentTarget[] = [];
    for (const { key, at } of visits.value) {
      if (result.length >= limit) break;
      const [kind, id = ''] = key.split(':');
      if (kind === 'item') {
        const item = itemById.get(id);
        const project = item && projectById.get(item.project_id);
        if (item && project) result.push({ key, at, kind, item, project });
      } else if (kind === 'list' || kind === 'board' || kind === 'backlog') {
        const project = projectById.get(id);
        if (project) result.push({ key, at, kind, project });
      }
    }
    return result;
  });
}

/** The route that opens a remembered project view. */
export function routeOfView(kind: ProjectViewKind): string {
  return kind === 'list' ? 'project' : kind;
}
