import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const APP_ID = '01938a00-0000-7000-8000-0000000000b1';
const ITEM_ID = '01938a00-0000-7000-8000-0000000000a1';
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const ITEM = {
  id: ITEM_ID,
  project_id: 'p1',
  number: 1,
  title: 'Login fails on Safari',
  status_id: 's1',
  version: 1,
};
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
  items: [ITEM],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};
const declarative = { mode: 'declarative', url: null, size: 'medium', allow_same_origin: false };
const APP = {
  id: APP_ID,
  manifest_id: 'com.example.board',
  name: 'Estimates',
  version: '1.0.0',
  granted_scopes: ['items:read'],
  installed_at: '2026-12-01T10:00:00Z',
  webhook: null,
  manifest_url: 'https://board.example.com/manifest.json',
  available_update: null,
  manifest_problem: null,
  custom_fields: [],
  locales: ['en'],
  ui: {
    item_side_panel: declarative,
    item_actions: [{ ...declarative, id: 'estimate', label_key: 'a.estimate', label: 'Estimate' }],
    settings_page: declarative,
    attachment_source: null,
  },
};

/** The trees the fake app answers with, by slot and pressed button. */
function tree(body: { slot: string; action?: string }) {
  if (body.slot === 'settings_page')
    return {
      type: 'card',
      title: 'Estimate scale',
      children: [{ type: 'text', text: 'Fibonacci' }],
    };
  if (body.slot === 'item_action') return { type: 'text', text: 'Pick a size for this item.' };
  if (body.action === 'refresh')
    return {
      type: 'card',
      title: 'Estimate',
      children: [
        { type: 'field', label: 'Points', value: '5' },
        { type: 'badge', label: 'Refreshed', tone: 'success' },
      ],
    };
  return {
    type: 'card',
    title: 'Estimate',
    children: [
      { type: 'field', label: 'Points', value: '3' },
      { type: 'text', text: 'Based on 4 similar items.' },
      {
        type: 'list',
        children: [{ type: 'link', label: 'Method', href: 'https://board.example.com/method' }],
      },
      { type: 'badge', label: 'Stale', tone: 'danger' },
      { type: 'divider' },
      { type: 'button', label: 'Refresh', action: 'refresh' },
    ],
  };
}

async function fakeServer(page: Page, fail = false) {
  const renders: Record<string, unknown>[] = [];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/apps') return route.fulfill(json(200, { apps: [APP] }));
    if (path === '/v1/members')
      return route.fulfill(
        json(200, {
          members: [{ actor: ME.actor, role: 'member', joined_at: '2026-10-01T08:00:00Z' }],
          next_cursor: null,
        }),
      );
    if (path === '/v1/mutations' && method === 'GET')
      return route.fulfill(json(200, { mutations: [] }));
    if (path === `/v1/apps/${APP_ID}/ui` && method === 'POST') {
      const body = route.request().postDataJSON() as { slot: string; action?: string };
      renders.push(body);
      if (fail && body.action) return route.fulfill(json(502, { reason_key: 'app.ui_failed' }));
      return route.fulfill(json(200, { tree: tree(body) }));
    }
    if (path === `/v1/items/${ITEM_ID}`) return route.fulfill(json(200, ITEM));
    if (path === `/v1/items/${ITEM_ID}/events`)
      return route.fulfill(json(200, { events: [], next_cursor: null }));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return renders;
}

test('keyboard only: a declarative app panel renders and its button asks the app again', async ({
  page,
}) => {
  const renders = await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  const ui = page.getByRole('group', { name: 'Estimates' });
  const card = ui.getByRole('group', { name: 'Estimate' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Points')).toBeVisible();
  await expect(card.getByText('Based on 4 similar items.')).toBeVisible();
  const link = card.getByRole('link', { name: 'Method (opens in a new tab)' });
  await expect(link).toHaveAttribute('href', 'https://board.example.com/method');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(renders).toEqual([{ slot: 'item_side_panel', item_id: ITEM_ID }]);

  await card.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('Refreshed')).toBeVisible();
  expect(renders.at(-1)).toEqual({ slot: 'item_side_panel', item_id: ITEM_ID, action: 'refresh' });
  // The button is gone from the new tree, so focus stays in the app's UI.
  await expect(ui).toBeFocused();
});

test('a failed button press keeps the tree and says so', async ({ page }) => {
  await fakeServer(page, true);
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  const ui = page.getByRole('group', { name: 'Estimates' });
  await ui.getByRole('button', { name: 'Refresh' }).click();
  await expect(ui.getByRole('alert')).toHaveText('Estimates couldn’t do that. Try again.');
  await expect(ui.getByRole('button', { name: 'Refresh' })).toBeVisible();
});

test('a declarative item action opens in a dialog', async ({ page }) => {
  const renders = await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  await page.getByRole('button', { name: 'App actions' }).click();
  await page.getByRole('menuitem', { name: 'Estimate' }).click();
  const dialog = page.getByRole('dialog', { name: 'Estimate' });
  await expect(dialog.getByText('Pick a size for this item.')).toBeVisible();
  expect(renders.at(-1)).toEqual({ slot: 'item_action', action_id: 'estimate', item_id: ITEM_ID });
});

test('a declarative settings page renders', async ({ page }) => {
  const renders = await fakeServer(page);
  await page.goto('/apps');
  await page.getByRole('link', { name: 'Estimates settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Estimates settings' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Estimate scale' })).toContainText('Fibonacci');
  expect(renders).toEqual([{ slot: 'settings_page' }]);
});

for (const theme of THEMES) {
  test(`declarative app UI has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto(`/projects/WEB/items/${ITEM_ID}`);
    await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('only our own words are translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}?locale=en-XA`);
  const link = page.locator('[data-app-ui] a');
  // The app's text is its own; the hint we add is ours.
  await expect(link).toHaveText(/^Method\s*⟦.*⟧$/su);
  await expect(page.locator('[data-app-ui]').getByText('Based on 4 similar items.')).toBeVisible();
});
