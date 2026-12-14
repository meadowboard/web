import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const ADA = { id: 'ada', kind: 'human', display_name: 'Ada' };
const PETR = { id: 'petr', kind: 'human', display_name: 'Petr' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const ITEM = {
  id: 'i1',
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
  actors: [ME.actor, ADA, PETR],
};

type Sent = { type: string; item_id?: string; state?: string; field?: string };

/** A fake server; returns what the page sent on the socket and a way to send it presence. */
async function fakeServer(page: Page) {
  const sent: Sent[] = [];
  let socket: WebSocketRoute | undefined;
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
    if (path === '/v1/items/i1/events')
      return route.fulfill(json(200, { events: [], next_cursor: null }));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (ws) => {
    socket = ws;
    ws.onMessage((message) => sent.push(JSON.parse(String(message)) as Sent));
    ws.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  const presence = (actorId: string, state: string, field?: string) =>
    socket!.send(
      JSON.stringify({
        type: 'presence',
        presence: {
          actor_id: actorId,
          item_id: 'i1',
          state,
          field: field ?? null,
          expires_at: new Date(Date.now() + 30_000).toISOString(),
        },
      }),
    );
  return { presence, sent: () => sent.filter((m) => m.type === 'presence') };
}

const presenceLine = (page: Page) => page.locator('[data-item-presence]');

test('shows who else has the item open, and tells them the user is here', async ({ page }) => {
  const server = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Login fails on Safari' }),
  ).toBeVisible();
  await expect
    .poll(() => server.sent())
    .toContainEqual({ type: 'presence', item_id: 'i1', state: 'viewing' });
  await expect(presenceLine(page)).toHaveCount(0);

  server.presence('ada', 'viewing');
  server.presence('petr', 'viewing');
  await expect(presenceLine(page)).toHaveText('Ada and Petr are also here');
  server.presence('petr', 'editing', 'body_md');
  await expect(presenceLine(page)).toContainText('Petr is editing the description');
  await expect(presenceLine(page)).toContainText('Ada is also here');
  server.presence('ada', 'idle');
  server.presence('petr', 'idle');
  await expect(presenceLine(page)).toHaveCount(0);
});

test('keyboard only: typing in the title tells others it is being edited', async ({ page }) => {
  const server = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await expect.poll(() => server.sent().length).toBeGreaterThan(0);
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect
    .poll(() => server.sent())
    .toContainEqual({ type: 'presence', item_id: 'i1', state: 'editing', field: 'title' });
  // Leaving the item for its project says the user is gone.
  await page.getByRole('link', { name: 'Website' }).first().focus();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => server.sent().at(-1))
    .toEqual({ type: 'presence', item_id: 'i1', state: 'idle' });
});

for (const theme of THEMES) {
  test(`presence has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    const server = await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(() => server.sent().length).toBeGreaterThan(0);
    server.presence('ada', 'viewing');
    server.presence('petr', 'editing', 'title');
    await expect(presenceLine(page)).toContainText('Petr is editing the title');
    await expectNoAxeViolations(page);
  });
}

test('presence is fully translated in the pseudo-locale', async ({ page }) => {
  const server = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1?locale=en-XA');
  await expect.poll(() => server.sent().length).toBeGreaterThan(0);
  server.presence('ada', 'viewing');
  server.presence('petr', 'editing', 'title');
  await expect(presenceLine(page).locator('p')).toHaveCount(2);
  for (const text of await presenceLine(page).locator('p').allTextContents())
    expect(text.trim()).toMatch(/^⟦.*⟧$/su);
});
