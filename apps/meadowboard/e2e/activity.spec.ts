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
  actors: [ME.actor, { id: 'bot', kind: 'agent', display_name: 'Triage bot' }],
};

const event = (id: string, type: string, payload: Record<string, unknown>, extra = {}) => ({
  seq: 1,
  id,
  type,
  schema_version: 1,
  workspace_id: 'w1',
  occurred_at: '2026-12-01T10:00:00Z',
  actor: { id: 'me', kind: 'human' },
  subject: { kind: 'item', id: 'i1' },
  payload,
  ...extra,
});

/** Two changes by the agent a few minutes apart, which fold into one line, then a comment. */
const RUN = [
  event(
    'r1',
    'item.updated',
    { version: 3, changes: { priority: { from: 0, to: 2 } } },
    { occurred_at: '2026-12-01T10:09:00Z', actor: { id: 'bot', kind: 'agent' } },
  ),
  event(
    'r2',
    'item.updated',
    { version: 2, changes: { title: { from: 'Login broken', to: 'Login fails on Safari' } } },
    { occurred_at: '2026-12-01T10:04:00Z', actor: { id: 'bot', kind: 'agent' } },
  ),
  event('r3', 'comment.created', { comment: {} }),
  event('r4', 'item.created', { item: {} }, { occurred_at: '2026-12-01T09:00:00Z' }),
];

/** A fake server with two pages of activity for the first item. */
async function fakeServer(page: Page, options: { run?: boolean } = {}) {
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/items/i1/events' && options.run)
      return route.fulfill(json(200, { events: RUN, next_cursor: null }));
    if (path === '/v1/items/i1/events')
      return route.fulfill(
        url.searchParams.get('cursor') === 'older'
          ? json(200, {
              events: [event('e3', 'item.created', { item: ITEMS[0] })],
              next_cursor: null,
            })
          : json(200, {
              events: [
                event(
                  'e1',
                  'item.link_added',
                  { to_item_id: 'i2', kind: 'duplicates', version: 2 },
                  {
                    actor: { id: 'bot', kind: 'agent' },
                    on_behalf_of: { id: 'me', kind: 'human' },
                  },
                ),
                event('e2', 'comment.created', { comment: {} }),
              ],
              next_cursor: 'older',
            }),
      );
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

const activity = (page: Page) => page.getByRole('region', { name: 'Activity' });

test('keyboard only: read the activity and show older events', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  const entries = activity(page).getByRole('listitem');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText(
    'Triage bot for Jana marked it as a duplicate of WEB-2 Safari users cannot sign in',
  );
  await activity(page).getByRole('button', { name: 'Show older activity' }).focus();
  await page.keyboard.press('Enter');
  await expect(entries).toHaveCount(3);
  await expect(entries.last()).toContainText('Jana created the item');
  await expect(activity(page).getByRole('button')).toHaveCount(0);
});

test('keyboard only: open a folded run of changes', async ({ page }) => {
  await fakeServer(page, { run: true });
  await page.goto('/projects/WEB/items/i1');
  const run = activity(page).locator('summary');
  await expect(run).toHaveText(/Triage bot made 2 changes/u);
  await run.focus();
  await page.keyboard.press('Enter');
  const folded = activity(page).locator('details[open] li');
  await expect(folded).toHaveCount(2);
  await expect(folded.first()).toContainText('Triage bot set the priority to High');
  await expect(folded.last()).toContainText(
    'Triage bot renamed it from “Login broken” to “Login fails on Safari”',
  );
  await expectNoAxeViolations(page);
});

test('keyboard only: the provenance lens shows who set each value', async ({ page }) => {
  await fakeServer(page, { run: true });
  await page.goto('/projects/WEB/items/i1');
  const priority = page.locator('.item-pickers .row').filter({ hasText: 'Priority' });
  const signature = priority.locator('.signature');
  const phone = test.info().project.name === 'phone';
  // The agent set the priority and no person has since, so it is signed even without the lens
  // (on a phone, signatures only show with the lens).
  if (!phone) {
    await expect(signature).toBeVisible();
    await expect(signature).toHaveCSS('opacity', '1');
  }
  await expect(signature).toContainText('Set by Triage bot');
  const status = page
    .locator('.item-pickers .row')
    .filter({ hasText: 'Status' })
    .locator('.signature');
  if (!phone) await expect(status).toHaveCSS('opacity', '0');
  await page.locator('body').press('Shift+P');
  await expect(page.locator('.item-pickers')).toHaveClass(/lens/u);
  await expect(status).toBeVisible();
  await expect(status).toHaveCSS('opacity', '1');
  await expect(status).toContainText('Set by Jana');
  await expectNoAxeViolations(page);
  // The More menu says the lens is on, and turns it off.
  await page.getByRole('button', { name: 'More item actions' }).focus();
  await page.keyboard.press('Enter');
  const item = page.getByRole('menuitemcheckbox', { name: 'Show who set each value' });
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.item-pickers')).not.toHaveClass(/lens/u);
});

for (const theme of THEMES) {
  test(`the activity has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await expect(activity(page).getByRole('listitem')).toHaveCount(2);
    await expectNoAxeViolations(page);
  });
}

test('the activity is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1?locale=en-XA');
  const region = page
    .locator('section')
    .filter({ has: page.locator('time') })
    .last();
  await expect(region.locator('li')).toHaveCount(2);
  const untranslated = await region.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], script, style, time')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
