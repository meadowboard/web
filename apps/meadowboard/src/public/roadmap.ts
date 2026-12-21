import type { StatusCategory } from '../workspace/index.ts';
import type { PublicItem, PublicRelease, PublicSnapshot, PublicStatus } from './api.ts';

/** Where an item stands, as its status's category. Unknown statuses count as backlog. */
export function categoryOf(
  item: Pick<PublicItem, 'status_id'>,
  statuses: ReadonlyMap<string, PublicStatus>,
): StatusCategory {
  return statuses.get(item.status_id)?.category ?? 'backlog';
}

const byRank = (a: PublicItem, b: PublicItem) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0);

/** The order items are drawn in a release's meadow: grown blades first, seeds last. */
const GROWTH: Record<StatusCategory, number> = {
  done: 0,
  review: 1,
  in_progress: 2,
  todo: 3,
  backlog: 4,
  cancelled: 5,
};

export interface ReleaseProgress {
  release: PublicRelease;
  /** Items in the release that are not cancelled, grown first, then by rank. */
  items: PublicItem[];
  done: number;
  inProgress: number;
  /** Items not started yet (to do and backlog). */
  waiting: number;
}

export interface Roadmap {
  /** Unreleased releases, soonest target first; those without a target come last. */
  upcoming: ReleaseProgress[];
  /** Open items that no upcoming release holds, by how close they are to being worked on. */
  now: PublicItem[];
  next: PublicItem[];
  later: PublicItem[];
  /** Released releases, newest first. */
  shipped: ReleaseProgress[];
}

function progress(
  release: PublicRelease,
  items: PublicItem[],
  statuses: ReadonlyMap<string, PublicStatus>,
): ReleaseProgress {
  const own = items
    .filter((item) => item.release_id === release.id && categoryOf(item, statuses) !== 'cancelled')
    .sort(
      (a, b) => GROWTH[categoryOf(a, statuses)] - GROWTH[categoryOf(b, statuses)] || byRank(a, b),
    );
  const count = (...categories: StatusCategory[]) =>
    own.filter((item) => categories.includes(categoryOf(item, statuses))).length;
  return {
    release,
    items: own,
    done: count('done'),
    inProgress: count('in_progress', 'review'),
    waiting: count('todo', 'backlog'),
  };
}

/**
 * The roadmap of a public project: what ships in which release, then the open work that no
 * release holds yet, then what already shipped.
 */
export function buildRoadmap(
  snapshot: Pick<PublicSnapshot, 'statuses' | 'releases' | 'items'>,
): Roadmap {
  const statuses = new Map(snapshot.statuses.map((status) => [status.id, status]));
  const unreleased = snapshot.releases
    .filter((release) => !release.released_at)
    .sort((a, b) => {
      if (a.target_on === b.target_on) return a.name.localeCompare(b.name);
      if (!a.target_on) return 1;
      if (!b.target_on) return -1;
      return a.target_on < b.target_on ? -1 : 1;
    });
  const released = snapshot.releases
    .filter((release) => release.released_at)
    .sort((a, b) => String(b.released_at).localeCompare(String(a.released_at)));
  const planned = new Set(unreleased.map((release) => release.id));
  const open = snapshot.items
    .filter((item) => !(item.release_id && planned.has(item.release_id)))
    .sort(byRank);
  const inCategory = (category: StatusCategory) =>
    open.filter((item) => categoryOf(item, statuses) === category);
  return {
    upcoming: unreleased.map((release) => progress(release, snapshot.items, statuses)),
    now: [...inCategory('in_progress'), ...inCategory('review')].sort(byRank),
    next: inCategory('todo'),
    later: inCategory('backlog'),
    shipped: released.map((release) => progress(release, snapshot.items, statuses)),
  };
}

export interface BoardColumn {
  status: PublicStatus;
  /** The cards shown, by rank; done columns show only the most recently changed ones. */
  items: PublicItem[];
  /** How many items the column holds in all. */
  total: number;
}

/** Done columns show this many of their most recently changed items. */
export const DONE_SHOWN = 20;

/** The read-only board: one column per status in workflow order, without cancelled ones. */
export function buildBoard(snapshot: Pick<PublicSnapshot, 'statuses' | 'items'>): BoardColumn[] {
  return snapshot.statuses
    .filter((status) => status.category !== 'cancelled')
    .map((status) => {
      const own = snapshot.items.filter((item) => item.status_id === status.id);
      const items =
        status.category === 'done'
          ? own.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, DONE_SHOWN)
          : own.sort(byRank);
      return { status, items, total: own.length };
    });
}

/** Whole days from `today` to `day`, both YYYY-MM-DD calendar dates. */
export function daysBetween(today: string, day: string): number {
  return Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
}
