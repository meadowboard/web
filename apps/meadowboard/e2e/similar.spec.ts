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
const ITEMS = [
  item('i1', 1, 'Login fails on Safari'),
  item('i2', 2, 'Safari users cannot sign in'),
  item('i3', 3, 'Sign-in page is slow'),
];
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

async function fakeServer(page: Page, options: { unavailable?: boolean } = {}) {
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
    if (path === '/v1/search/similar')
      return route.fulfill(
        options.unavailable
          ? json(409, { reason_key: 'search.embeddings_unavailable' })
          : json(200, {
              model: 'embed-1',
              results: [
                { item: ITEMS[1], score: 0.93 },
                { item: ITEMS[2], score: 0.81 },
              ],
            }),
      );
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  const sent: { type: string; mutation?: { name: string; args: unknown } }[] = [];
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
    socket.onMessage((message) => sent.push(JSON.parse(String(message))));
  });
  return sent;
}

const section = (page: Page) => page.getByRole('region', { name: 'Similar items' });

test('keyboard only: find similar items and mark a duplicate', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await section(page).getByRole('button', { name: 'Find similar items' }).focus();
  await page.keyboard.press('Enter');
  const rows = section(page).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('93% match');
  await expect(page.getByRole('status')).toHaveText('Found 2 similar items.');

  await section(page)
    .getByRole('button', { name: 'Mark as duplicate of Safari users cannot sign in' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(rows.first()).toContainText('Marked as duplicate');
  await expect(rows.first().getByRole('link')).toBeFocused();
  await expect(page.getByRole('region', { name: 'Links' })).toContainText(
    'Safari users cannot sign in',
  );
});

test('without an embedding model it points to AI models', async ({ page }) => {
  await fakeServer(page, { unavailable: true });
  await page.goto('/projects/WEB/items/i1');
  await section(page).getByRole('button', { name: 'Find similar items' }).click();
  await expect(section(page).getByRole('alert')).toContainText('needs an embedding model');
  await expect(section(page).getByRole('link', { name: 'AI models' })).toHaveAttribute(
    'href',
    '/models',
  );
});

for (const theme of THEMES) {
  test(`similar items have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await section(page).getByRole('button', { name: 'Find similar items' }).click();
    await expect(section(page).getByRole('listitem')).toHaveCount(2);
    await expectNoAxeViolations(page);
  });
}

test('similar items are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1?locale=en-XA');
  // Headings are accented here, so find the section by its class.
  const region = page.locator('section.similar');
  await region.getByRole('button').click();
  await expect(region.getByRole('listitem')).toHaveCount(2);
  const untranslated = await region.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], a, script, style')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
