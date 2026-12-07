import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const APP_ID = '01938a00-0000-7000-8000-0000000000f1';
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
const APP = {
  id: APP_ID,
  manifest_id: 'com.example.files',
  name: 'Files',
  version: '1.0.0',
  granted_scopes: ['items:read', 'comments:write'],
  installed_at: '2026-12-01T10:00:00Z',
  webhook: null,
  manifest_url: 'https://files.example.com/manifest.json',
  available_update: null,
  manifest_problem: null,
  custom_fields: [],
  locales: ['en', 'de'],
  ui: {
    item_side_panel: {
      mode: 'iframe',
      url: 'https://files.example.com/ui/panel',
      size: 'medium',
      allow_same_origin: false,
    },
    item_actions: [],
    settings_page: null,
    attachment_source: null,
  },
};

/** A tiny app page that speaks the bridge: it shows the item's title and can add a comment. */
const PANEL = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Files</title></head>
<body>
<p id="title">…</p>
<button id="comment" type="button">Comment from Files</button>
<p id="status" role="status"></p>
<script>
let port;
let itemId;
const send = (m) => port.postMessage(Object.assign({ mb: 'app-bridge', v: 1 }, m));
window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || d.mb !== 'app-bridge' || d.type !== 'connect' || e.source !== window.parent) return;
  port = e.ports[0];
  itemId = d.context.item_id;
  document.documentElement.dataset.locale = d.locale;
  port.onmessage = (ev) => {
    const r = ev.data;
    if (r.type !== 'response') return;
    if (r.reply_to === 'get') document.getElementById('title').textContent = 'Item: ' + r.result.title;
    if (r.reply_to === 'comment')
      document.getElementById('status').textContent = r.ok ? 'Commented' : 'Refused: ' + r.error.reason_key;
  };
  send({ type: 'ready' });
  send({ type: 'request', id: 'get', method: 'item.get', params: { item_id: itemId } });
  send({ type: 'request', id: 'size', method: 'resize', params: { height: 180 } });
});
document.getElementById('comment').addEventListener('click', () =>
  send({ type: 'request', id: 'comment', method: 'mutation.submit', params: { mutation: {
    client_mutation_id: '01938a00-0000-7000-8000-0000000000c1', name: 'addComment', version: 1,
    args: { comment_id: '01938a00-0000-7000-8000-0000000000c2', item_id: itemId, body_md: 'Hi' } } } }));
window.parent.postMessage({ mb: 'app-bridge', v: 1, type: 'hello', versions: [1] }, '*');
</script>
</body></html>`;

/** A fake server; `risk` is how its mutation catalogue rates addComment. */
async function fakeServer(page: Page, risk: 'low' | 'high' = 'high') {
  const mutations: Record<string, unknown>[] = [];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('https://files.example.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: PANEL }),
  );
  await page.route('**/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/apps') return route.fulfill(json(200, { apps: [APP] }));
    if (path === '/v1/mutations' && route.request().method() === 'GET')
      return route.fulfill(
        json(200, {
          mutations: [
            {
              name: 'addComment',
              versions: [1],
              scopes: ['comments:write'],
              actors: ['human', 'agent', 'app'],
              risk,
              proposable: true,
              config: null,
            },
          ],
        }),
      );
    if (path === `/v1/items/${ITEM_ID}`) return route.fulfill(json(200, ITEM));
    if (path === `/v1/items/${ITEM_ID}/events`)
      return route.fulfill(json(200, { events: [], next_cursor: null }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      mutations.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

const panel = (page: Page) => page.frameLocator('iframe[title="Files"]');

test('an app panel reads the item through the bridge', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  await expect(page.getByRole('heading', { level: 2, name: 'Apps' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Files' })).toBeVisible();
  const frame = page.locator('iframe[title="Files"]');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-popups');
  await expect(frame).toHaveAttribute(
    'src',
    /^https:\/\/files\.example\.com\/ui\/panel\?mb_locale=en&mb_theme=/,
  );
  await expect(panel(page).locator('#title')).toHaveText('Item: Login fails on Safari');
  await expect(frame).toHaveCSS('block-size', '180px');
});

test('keyboard only: an app asks to change something and the person allows it', async ({
  page,
}) => {
  const mutations = await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  await expect(panel(page).locator('#title')).toHaveText('Item: Login fails on Safari');
  await panel(page).getByRole('button', { name: 'Comment from Files' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Let Files make a change?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Don’t allow' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Allow', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page).locator('#status')).toHaveText('Commented');
  expect(mutations).toEqual([expect.objectContaining({ name: 'addComment', via_app: APP_ID })]);
});

test('a low-risk change goes through without asking', async ({ page }) => {
  const mutations = await fakeServer(page, 'low');
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  await expect(panel(page).locator('#title')).toHaveText('Item: Login fails on Safari');
  await panel(page).getByRole('button', { name: 'Comment from Files' }).click();
  await expect(panel(page).locator('#status')).toHaveText('Commented');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(mutations).toEqual([expect.objectContaining({ name: 'addComment', via_app: APP_ID })]);
});

test('a change the person refuses never reaches the server', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}`);
  await expect(panel(page).locator('#title')).toHaveText('Item: Login fails on Safari');
  await panel(page).getByRole('button', { name: 'Comment from Files' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Don’t allow' }).click();
  await expect(panel(page).locator('#status')).toHaveText('Refused: bridge.user_cancelled');
  expect(mutations).toEqual([]);
});

for (const theme of THEMES) {
  test(`app panels have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto(`/projects/WEB/items/${ITEM_ID}`);
    await expect(panel(page).locator('#title')).toHaveText('Item: Login fails on Safari');
    await expectNoAxeViolations(page);
  });
}

test('app panels are translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/projects/WEB/items/${ITEM_ID}?locale=en-XA`);
  const section = page.locator('[data-app-panels]');
  await expect(section.locator(':scope > h2')).toHaveText(/^⟦.*⟧$/su);
  // The app's own name is its own text, not ours.
  await expect(section.locator('h3')).toHaveAttribute('translate', 'no');
});
