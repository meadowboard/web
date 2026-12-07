import type { Page, Route } from '@playwright/test';

/** A public project as a server without credentials would answer for it. */
const id = (n: number) => `01938a00-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const PROJECT = {
  id: id(1),
  key: 'FIELD',
  name: 'Field notes',
  visibility: 'public',
  description_md:
    'An offline-first notebook for people who map plants, birds and soil on foot. We plan in the open: this page is the live state of the work.\n\nSecond paragraph, only on the full description.',
  lead_actor_id: null,
  features: ['releases'],
  team_id: null,
  archived_at: null,
  version: 3,
  created_at: '2026-09-01T08:00:00Z',
  updated_at: '2026-12-06T08:00:00Z',
};

const status = (n: number, category: string, position: number, name: string | null = null) => ({
  id: id(100 + n),
  project_id: PROJECT.id,
  name,
  name_key: name ? null : `status.${category}`,
  category,
  position,
  version: 1,
});
export const STATUSES = [
  status(1, 'backlog', 0),
  status(2, 'todo', 1),
  status(3, 'in_progress', 2),
  status(4, 'in_progress', 3, 'In review'),
  status(5, 'done', 4),
  status(6, 'cancelled', 5),
];
const [BACKLOG, TODO, DOING, REVIEW, DONE, CANCELLED] = STATUSES.map((s) => s.id) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

export const LABELS = [
  { id: id(201), project_id: PROJECT.id, name: 'Offline', color: 'teal', version: 1 },
  { id: id(202), project_id: PROJECT.id, name: 'Accessibility', color: 'purple', version: 1 },
  { id: id(203), project_id: PROJECT.id, name: 'Bug', color: 'red', version: 1 },
];
const [OFFLINE, A11Y, BUG] = LABELS.map((l) => l.id) as [string, string, string];

/** Two days relative to today, so the roadmap always has a release coming up. */
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

export const RELEASES = [
  {
    id: id(301),
    project_id: PROJECT.id,
    name: '2.4 · Trails',
    description_md: 'Record a walk as a trail and attach notes to points along it.',
    starts_on: day(-20),
    target_on: day(13),
    released_at: null,
    version: 1,
  },
  {
    id: id(302),
    project_id: PROJECT.id,
    name: '2.5 · Shared field trips',
    description_md: '',
    starts_on: null,
    target_on: day(70),
    released_at: null,
    version: 1,
  },
  {
    id: id(303),
    project_id: PROJECT.id,
    name: '2.3 · Dark mode',
    description_md: 'Night-friendly colours for dusk surveys.',
    starts_on: null,
    target_on: day(-30),
    released_at: `${day(-28)}T15:00:00Z`,
    version: 2,
  },
];
const [TRAILS, TRIPS, DARK] = RELEASES.map((r) => r.id) as [string, string, string];

let number = 0;
const item = (
  title: string,
  status_id: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => {
  number += 1;
  return {
    id: id(1000 + number),
    project_id: PROJECT.id,
    number,
    title,
    body_md: '',
    status_id,
    priority: 0,
    assignee_actor_id: null,
    cycle_id: null,
    release_id: null,
    parent_item_id: null,
    start_on: null,
    due_on: null,
    estimate: null,
    label_ids: [],
    custom_fields: {},
    rank: `a${String(number).padStart(3, '0')}`,
    confidential: false,
    embargo_until: null,
    version: 1,
    created_by_actor_id: id(9001),
    created_at: '2026-11-01T08:00:00Z',
    updated_at: `2026-12-0${(number % 6) + 1}T08:00:00Z`,
    ...extra,
  };
};

export const ITEMS = [
  item('Record a walk as a trail', DONE, { release_id: TRAILS, priority: 2 }),
  item('Pin a note to a point on the trail', REVIEW, {
    release_id: TRAILS,
    priority: 2,
    label_ids: [OFFLINE],
    body_md:
      'When you stop on a walk, tap **Pin here** to attach a note to that point.\n\n- Works offline\n- Keeps the GPS accuracy with the pin',
    start_on: day(-6),
    due_on: day(9),
  }),
  item('Trail list reads distances in the screen reader', DOING, {
    release_id: TRAILS,
    priority: 1,
    label_ids: [A11Y, BUG],
  }),
  item('Export a trail as GPX', TODO, { release_id: TRAILS, priority: 3 }),
  item('Simplify long trails before saving', TODO, { release_id: TRAILS, priority: 4 }),
  item('Pause recording when the phone is still', DONE, { release_id: TRAILS }),
  item('Invite people to a field trip', TODO, { release_id: TRIPS, priority: 2 }),
  item('Merge notes from two phones without losing either', BACKLOG, {
    release_id: TRIPS,
    label_ids: [OFFLINE],
  }),
  item('Show who wrote each note on a trip', BACKLOG, { release_id: TRIPS }),
  item('Sync photos over a metered connection only when asked', DOING, {
    priority: 2,
    label_ids: [OFFLINE],
  }),
  item('Larger tap targets on the species picker', TODO, { priority: 3, label_ids: [A11Y] }),
  item('Plant names in Latin and the local language', TODO, { priority: 4 }),
  item('Import observations from a CSV file', BACKLOG),
  item('Watch app for quick tallies', BACKLOG),
  item('Weather at the time of each note', BACKLOG, { priority: 4 }),
  item('Dark theme for the map tiles', DONE, { release_id: DARK, label_ids: [A11Y] }),
  item('Dim the screen less at night', DONE, { release_id: DARK }),
  item('Old sync engine', CANCELLED),
];
// The first trail item has a sub-item.
ITEMS.push(
  item('Snap pins to the nearest trail point', TODO, {
    release_id: TRAILS,
    parent_item_id: ITEMS[1]!.id,
  }),
);

export const COMMENTS = [
  {
    id: id(5001),
    item_id: ITEMS[1]!.id,
    author_actor_id: id(9001),
    on_behalf_of_actor_id: null,
    body_md: 'Tried it on a two-hour walk with no signal: every pin synced once I was back.',
    created_at: '2026-12-05T17:20:00Z',
    edited_at: null,
  },
  {
    id: id(5002),
    item_id: ITEMS[1]!.id,
    author_actor_id: id(9002),
    on_behalf_of_actor_id: null,
    body_md: 'Could the pin keep the compass heading too?',
    created_at: '2026-12-06T09:02:00Z',
    edited_at: '2026-12-06T09:05:00Z',
  },
];

/** Every string of user data above, which the pseudo-locale leaves as it is. */
export const USER_TEXT = new Set<string>([
  PROJECT.name,
  PROJECT.key,
  ...STATUSES.flatMap((s) => (s.name ? [s.name] : [])),
  ...LABELS.map((l) => l.name),
  ...RELEASES.map((r) => r.name),
  ...ITEMS.map((i) => String(i.title)),
]);

export interface PublicServer {
  requests: { path: string; cookie?: string; authorization?: string }[];
  offline: boolean;
}

/** Answers the anonymous reads of the public project; anything else is not found. */
export async function publicServer(page: Page): Promise<PublicServer> {
  const server: PublicServer = { requests: [], offline: false };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({
      status,
      contentType: status >= 400 ? 'application/problem+json' : 'application/json',
      body: JSON.stringify(body),
    });
  await page.route('**/v1/**', async (route) => {
    if (server.offline) return route.abort('internetdisconnected');
    const url = new URL(route.request().url());
    const headers = route.request().headers();
    server.requests.push({
      path: url.pathname,
      cookie: headers.cookie,
      authorization: headers.authorization,
    });
    const path = url.pathname;
    if (path === '/v1/projects')
      return json(route, 200, { projects: [PROJECT], next_cursor: null });
    if (path === `/v1/projects/${PROJECT.id}`)
      return json(route, 200, {
        project: PROJECT,
        statuses: STATUSES,
        labels: LABELS,
        cycles: [],
        releases: RELEASES,
      });
    if (path === `/v1/projects/${PROJECT.id}/items`)
      return json(route, 200, { items: ITEMS, next_cursor: null });
    const comments = /^\/v1\/items\/([^/]+)\/comments$/.exec(path);
    if (comments)
      return json(route, 200, {
        comments: COMMENTS.filter((comment) => comment.item_id === comments[1]),
        next_cursor: null,
      });
    return json(route, 404, { reason_key: 'problem.not_found', title: 'Not found' });
  });
  return server;
}
