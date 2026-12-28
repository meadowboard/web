import type { Cycle, Item, Status } from '../workspace/index.ts';

/** One cycle of the velocity chart: the work planned in it and the work finished. */
export interface VelocityPoint {
  cycle: Cycle;
  /** The items in the cycle, other than cancelled ones: counted, or their estimates summed. */
  planned: number;
  /** The items in the cycle that are done. */
  completed: number;
  /** Whether the cycle is still running. */
  current: boolean;
}

/** How many cycles the chart shows, most recent last. */
export const VELOCITY_CYCLES = 8;

/**
 * The velocity of a project's cycles that have started, oldest first. It is worked out from the
 * items as they are now: unfinished items moved on to a later cycle count in that cycle. Archived
 * items still count, because archiving finished work doesn't undo it.
 */
export function velocityPoints(
  cycles: readonly Cycle[],
  items: readonly Item[],
  statuses: readonly Status[],
  projectId: string,
  measure: 'count' | 'estimate',
  today: string,
  limit = VELOCITY_CYCLES,
): VelocityPoint[] {
  const category = new Map(statuses.map((s) => [s.id, s.category]));
  const started = cycles
    .filter((c) => c.project_id === projectId && c.starts_on <= today)
    .toSorted((a, b) => a.starts_on.localeCompare(b.starts_on) || a.id.localeCompare(b.id))
    .slice(-limit);
  const points = new Map(
    started.map((cycle) => [
      cycle.id,
      { cycle, planned: 0, completed: 0, current: cycle.ends_on >= today } as VelocityPoint,
    ]),
  );
  for (const item of items) {
    const point = item.cycle_id ? points.get(item.cycle_id) : undefined;
    if (!point) continue;
    const kind = category.get(item.status_id);
    if (kind === 'cancelled') continue;
    const value = measure === 'estimate' ? (item.estimate ?? 0) : 1;
    point.planned += value;
    if (kind === 'done') point.completed += value;
  }
  return [...points.values()];
}

/** The work planned in one cycle: its items other than cancelled ones, counted or summed. */
export function plannedWork(
  items: readonly Item[],
  statuses: readonly Status[],
  cycleId: string,
  measure: 'count' | 'estimate',
): number {
  const cancelled = new Set(statuses.filter((s) => s.category === 'cancelled').map((s) => s.id));
  return items
    .filter((item) => item.cycle_id === cycleId && !cancelled.has(item.status_id))
    .reduce((sum, item) => sum + (measure === 'estimate' ? (item.estimate ?? 0) : 1), 0);
}

/** The work finished per cycle, on average, over the last three cycles that have ended. */
export function averageVelocity(
  points: readonly VelocityPoint[],
): { value: number; cycles: number } | undefined {
  const ended = points.filter((p) => !p.current).slice(-3);
  if (ended.length === 0) return undefined;
  const total = ended.reduce((sum, p) => sum + p.completed, 0);
  return { value: Math.round((total / ended.length) * 10) / 10, cycles: ended.length };
}
