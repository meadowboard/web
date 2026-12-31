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
  statuses: [
    {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
    {
      id: 's2',
      project_id: 'p1',
      name_key: null,
      name: 'Doing',
      category: 'in_progress',
      position: 1,
    },
  ],
  labels: [{ id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' }],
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

const FILE = {
  name: 'backlog.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    ['Title,Status,Labels,Assignee', 'Fix login,Doing,Bug;Crash,Jana', 'Write docs,,,Ann'].join(
      '\n',
    ),
  ),
};

async function fakeServer(page: Page) {
  const mutations: { name: string; args: Record<string, unknown> }[] = [];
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
    if (path === '/v1/projects/p1/templates') return route.fulfill(json(200, { templates: [] }));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
    socket.onMessage((data) => {
      const message = JSON.parse(String(data)) as {
        type: string;
        mutation?: (typeof mutations)[number] & { client_mutation_id: string };
      };
      if (message.type !== 'mutation' || !message.mutation) return;
      mutations.push(message.mutation);
      socket.send(
        JSON.stringify({
          type: 'result',
          client_mutation_id: message.mutation.client_mutation_id,
          result: { status: 'applied', seq: mutations.length + 1 },
        }),
      );
    });
  });
  return mutations;
}

const section = (page: Page) =>
  page.getByRole('main').getByRole('region', { name: 'Import items' });

test('keyboard only: add the items of a CSV file to the project', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto('/projects/WEB/settings');
  await section(page).getByLabel('CSV file').setInputFiles(FILE);
  await expect(section(page).getByText('2 items to add.')).toBeVisible();
  await expect(section(page).getByRole('listitem')).toHaveText([
    'Label “Crash”, line 2',
    'Person “Ann”, line 3',
  ]);
  await section(page).getByLabel('CSV file').focus();
  await page.keyboard.press('Tab');
  await expect(section(page).getByRole('button', { name: 'Add 2 items' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Added 2 items to WEB.');
  await expect.poll(() => mutations.map((m) => m.args.title)).toEqual(['Fix login', 'Write docs']);
  expect(mutations[0]).toMatchObject({
    name: 'createItem',
    args: { project_id: 'p1', status_id: 's2', label_ids: ['l1'], assignee_actor_id: 'me' },
  });
});

for (const theme of THEMES) {
  test(`import items has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/settings');
    await section(page).getByLabel('CSV file').setInputFiles(FILE);
    await expect(section(page).getByRole('button', { name: 'Add 2 items' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
