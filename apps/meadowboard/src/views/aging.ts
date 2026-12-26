import type { Item, Project, Status } from '../workspace/index.ts';

const DAY = 86_400_000;

/** A column of the aging chart: one status of a project, or a status category across projects. */
export interface AgingColumn {
  key: string;
  /** The status shown, for a project's chart; the category's statuses, for a team's. */
  statusIds: ReadonlySet<string>;
  /** A status, or the category's message key. */
  status?: Status;
  categoryKey?: string;
}

/** One item that is being worked on, with how long it has been in its status. */
export interface AgingPoint {
  item: Item;
  column: number;
  /** Days since the item entered its status (fractional). */
  days: number;
}

/** The categories of work under way: started and not finished. */
export const WORKING_CATEGORIES = ['in_progress', 'review'] as const;

/**
 * The aging chart's columns. One project's chart has a column per in-progress or review status,
 * in workflow order. A team's projects have different workflows, so its chart has a column per
 * category instead.
 */
export function agingColumns(statuses: readonly Status[], projects: readonly Project[]) {
  const working = statuses.filter((s) =>
    (WORKING_CATEGORIES as readonly string[]).includes(s.category),
  );
  if (projects.length === 1) {
    return working
      .filter((s) => s.project_id === projects[0]!.id)
      .toSorted((a, b) => a.position - b.position)
      .map<AgingColumn>((status) => ({ key: status.id, statusIds: new Set([status.id]), status }));
  }
  const ids = new Set(projects.map((p) => p.id));
  return WORKING_CATEGORIES.map<AgingColumn>((category) => ({
    key: category,
    categoryKey: `insights.series.${category}`,
    statusIds: new Set(
      working.filter((s) => s.category === category && ids.has(s.project_id)).map((s) => s.id),
    ),
  }));
}

/**
 * The items under way in the columns, oldest in their status first. An item synced before the
 * server recorded when it entered its status counts from its creation.
 */
export function agingPoints(
  items: readonly Item[],
  columns: readonly AgingColumn[],
  now: number,
): AgingPoint[] {
  const points: AgingPoint[] = [];
  for (const item of items) {
    if (item.archived_at) continue;
    const column = columns.findIndex((c) => c.statusIds.has(item.status_id));
    if (column < 0) continue;
    const since = Date.parse(item.status_changed_at ?? item.created_at ?? '');
    if (Number.isNaN(since)) continue;
    points.push({ item, column, days: Math.max(0, now - since) / DAY });
  }
  return points.sort((a, b) => b.days - a.days || a.item.id.localeCompare(b.item.id));
}
