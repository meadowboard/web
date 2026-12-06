import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const item = (id: string, number: number, title: string) => ({
  id,
  project_id: 'p1',
  number,
  title,
  status_id: 's1',
  version: 1,
});
const ITEMS = [item('i1', 1, 'Login fails on Safari')];
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
  statuses: [
    {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  ],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: ITEMS,
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

/** A fake server that remembers whether Jana watches the item. */
async function fakeServer(page: Page) {
  let watching = false;
  const mutations: { name: string; args: unknown }[] = [];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/items/i1')
      return route.fulfill(json(200, { item: ITEMS[0], links: [], attachments: [], watching }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as { name: string; args: unknown };
      mutations.push(mutation);
      if (mutation.name === 'watchItem') watching = true;
      if (mutation.name === 'unwatchItem') watching = false;
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

test('keyboard only: watch an item, and the choice survives a reload', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  const watch = page.getByRole('button', { name: 'Watch' });
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await watch.focus();
  await page.keyboard.press('Enter');
  await expect(watch).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status')).toHaveText('You are watching this item.');
  expect(mutations.map((m) => m.name)).toEqual(['watchItem']);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Watch' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Watch' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('status')).toHaveText('You stopped watching this item.');
  expect(mutations.map((m) => m.name)).toEqual(['watchItem', 'unwatchItem']);
});

for (const theme of THEMES) {
  test(`the watch button has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await expect(page.getByRole('button', { name: 'Watch' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
