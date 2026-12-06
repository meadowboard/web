import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'admin' };
const ADA = { id: 'a2', kind: 'human', display_name: 'Ada' };
const BOT = { id: 'a3', kind: 'agent', display_name: 'Triage bot' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const item = (id: string, number: number, title: string) => ({
  id,
  project_id: 'p1',
  number,
  title,
  status_id: 's1',
  confidential: true,
  version: 1,
});
const ITEMS = [item('i1', 1, 'Security hole in the login')];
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
  actors: [ME.actor, ADA, BOT],
};

/** A fake server that remembers who was given access to the item. */
async function fakeServer(page: Page) {
  let granted = [BOT];
  const mutations: { name: string; args: { actor_id: string } }[] = [];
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
    if (path === '/v1/actors' && url.searchParams.get('item') === 'i1')
      return route.fulfill(json(200, { actors: granted, next_cursor: null }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as (typeof mutations)[number];
      mutations.push(mutation);
      if (mutation.name === 'grantItemAccess')
        granted = [...granted, [ADA, BOT].find((a) => a.id === mutation.args.actor_id)!];
      if (mutation.name === 'revokeItemAccess')
        granted = granted.filter((a) => a.id !== mutation.args.actor_id);
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

test('keyboard only: give someone access to a confidential item, then take it away', async ({
  page,
}) => {
  const mutations = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  const access = page.getByRole('region', { name: 'Who else can see it' });
  await expect(access.getByRole('listitem')).toHaveText([/Triage bot\s*Agent/]);
  const picker = access.getByRole('combobox', { name: 'Give access to' });
  await picker.focus();
  await picker.selectOption('Ada');
  await page.keyboard.press('Tab');
  await expect(access.getByRole('button', { name: 'Give access' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Ada can now see this item.');
  await expect(access.getByRole('listitem')).toHaveText([/^\s*Ada/, /Triage bot/]);

  await access.getByRole('button', { name: 'Remove access Ada' }).focus();
  await page.keyboard.press('Enter');
  await expect(access.getByRole('listitem')).toHaveText([/Triage bot/]);
  await expect(access.getByRole('button', { name: 'Remove access Triage bot' })).toBeFocused();
  expect(mutations.map((m) => [m.name, m.args.actor_id])).toEqual([
    ['grantItemAccess', 'a2'],
    ['revokeItemAccess', 'a2'],
  ]);
});

for (const theme of THEMES) {
  test(`item access has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await expect(page.getByRole('region', { name: 'Who else can see it' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
