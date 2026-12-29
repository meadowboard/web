import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
  statuses: [],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

/** A fake server whose sync stream refuses every connection until `recover()`. */
async function brokenStream(page: Page) {
  let healthy = false;
  let connect = () => {};
  const connected = new Promise<void>((resolve) => (connect = resolve));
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
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (ws) => {
    if (!healthy) {
      void ws.close({ code: 1011, reason: 'unavailable' });
      return;
    }
    ws.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
    connect();
  });
  return {
    /** Resolves once the sync stream is live. */
    connected,
    recover() {
      healthy = true;
    },
  };
}

const syncState = (page: Page) => page.locator('header .sync-state');

test('says when syncing keeps failing, and Retry reconnects from the keyboard', async ({
  page,
}) => {
  const server = await brokenStream(page);
  await page.goto('/projects');
  await expect(syncState(page)).toContainText("Couldn't sync", { timeout: 10_000 });
  server.recover();
  const retry = syncState(page).getByRole('button', { name: 'Retry' });
  await retry.focus();
  await page.keyboard.press('Enter');
  // Everything saved is the normal case, so nothing is shown.
  await expect(syncState(page)).toHaveCount(0);
});

test('keyboard only: list the changes waiting to sync', async ({ page }) => {
  await brokenStream(page);
  await page.goto('/projects/WEB');
  await expect(syncState(page)).toContainText("Couldn't sync", { timeout: 10_000 });
  await page.getByRole('button', { name: 'New item' }).first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('Write the launch post');
  await page.keyboard.press('Enter');
  const changes = syncState(page).getByRole('button', { name: /1 change kept on this device/ });
  await expect(changes).toHaveAttribute('aria-expanded', 'false');
  await changes.focus();
  await page.keyboard.press('Enter');
  await expect(changes).toHaveAttribute('aria-expanded', 'true');
  await expect(syncState(page).getByRole('listitem')).toHaveText([
    'New item: Write the launch post',
  ]);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Enter');
  await expect(syncState(page).getByRole('listitem')).toHaveCount(0);
});

test('keyboard only: offline, the sync state says when it last synced', async ({
  page,
  context,
}) => {
  const server = await brokenStream(page);
  server.recover();
  await page.goto('/projects');
  await expect(page.getByRole('main').getByRole('link', { name: /Website/ })).toBeVisible();
  // Offline only has a "last synced" time once the app has synced.
  await server.connected;
  await expect(syncState(page)).toHaveCount(0);
  await context.setOffline(true);
  const offline = syncState(page).getByRole('button', { name: 'Offline' });
  await expect(offline).toHaveAttribute('aria-expanded', 'false');
  await offline.focus();
  await page.keyboard.press('Enter');
  await expect(offline).toHaveAttribute('aria-expanded', 'true');
  await expect(syncState(page).locator('time')).toHaveText(/^Last synced /);
  await expect(syncState(page).getByRole('button', { name: 'Sync now' })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await context.setOffline(false);
  await expect(syncState(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Back online. All changes saved.');
});

test('a change that waits marks its row, with a tooltip and a description', async ({
  page,
  isMobile,
}) => {
  await brokenStream(page);
  await page.goto('/projects/WEB');
  await expect(syncState(page)).toContainText("Couldn't sync", { timeout: 10_000 });
  await page.getByRole('button', { name: 'New item' }).first().click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Write the launch post');
  await page.keyboard.press('Enter');
  const row = page.locator('.item-list li', { hasText: 'Write the launch post' });
  const link = row.getByRole('link', { name: 'Write the launch post' });
  await expect(link).toBeVisible();
  await expect(row.locator('.pending-mark')).toBeVisible();
  await expect(link).toHaveAccessibleDescription('Waiting to sync');
  const box = await row.locator('.pending-mark svg').boundingBox();
  expect(box?.width).toBeCloseTo(12, 0);
  // The tooltip is for pointer users and repeats the description, so it is hidden from the
  // accessibility tree; touch input shows none.
  if (!isMobile) {
    await row.locator('.pending-mark').hover();
    await expect(page.locator('[role="tooltip"]:visible')).toHaveText('Waiting to sync');
  }
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`the failing sync state has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await brokenStream(page);
    await page.goto('/projects');
    await expect(syncState(page)).toContainText("Couldn't sync", { timeout: 10_000 });
    await expectNoAxeViolations(page);
  });
}
