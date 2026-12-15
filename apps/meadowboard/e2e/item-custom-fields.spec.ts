import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, showAllProperties, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'admin' };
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
  ],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [
    {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Attach the signed contract',
      status_id: 's1',
      custom_fields: { 'org.example.gone': { ticket: 'T-9' } },
      version: 1,
    },
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};
const APPS = [
  {
    id: 'app1',
    manifest_id: 'com.example.files',
    name: 'Files',
    version: '1.0.0',
    granted_scopes: ['items:read', 'items:write'],
    installed_at: '2026-11-01T10:00:00Z',
    webhook: null,
    manifest_url: 'https://files.example.com/manifest.json',
    available_update: null,
    manifest_problem: null,
    custom_fields: [
      { key: 'storage_path', type: 'string', label_key: 'fields.path', label: 'Storage path' },
      { key: 'synced', type: 'boolean', label_key: 'fields.synced', label: 'Synced' },
      {
        key: 'tier',
        type: 'enum',
        label_key: 'fields.tier',
        label: 'Storage tier',
        options: [
          { value: 'hot', label_key: 'fields.tier.hot', label: 'Hot' },
          { value: 'cold', label_key: 'fields.tier.cold', label: 'Cold' },
        ],
      },
    ],
  },
];

type Mutation = { name: string; args: Record<string, unknown> };

async function fakeServer(page: Page) {
  const mutations: Mutation[] = [];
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
    if (path === '/v1/apps') return route.fulfill(json(200, { apps: APPS }));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
    socket.onMessage((message) => {
      const sent = JSON.parse(String(message)) as { type: string; mutation?: Mutation };
      if (sent.type === 'mutation' && sent.mutation) mutations.push(sent.mutation);
    });
  });
  return mutations;
}

test('keyboard only: fill in fields an app adds to items', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  const fields = page.getByRole('group', { name: 'Fields from Files' });
  const path = fields.getByRole('textbox', { name: 'Storage path' });
  await path.focus();
  await page.keyboard.type('/contracts/acme.pdf');
  await page.keyboard.press('Tab');
  await expect(fields.getByRole('checkbox', { name: 'Synced' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Storage path saved.');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await fields.getByRole('combobox', { name: 'Storage tier' }).selectOption('Cold');
  await expect(page.getByRole('status')).toHaveText('Storage tier saved.');

  await expect
    .poll(() => mutations.map((m) => [m.name, m.args.app, m.args.key, m.args.value]))
    .toEqual([
      ['setCustomFieldValue', 'com.example.files', 'storage_path', '/contracts/acme.pdf'],
      ['setCustomFieldValue', 'com.example.files', 'synced', true],
      ['setCustomFieldValue', 'com.example.files', 'tier', 'cold'],
    ]);

  const leftovers = page.getByRole('region', { name: 'Other app fields' });
  await expect(leftovers.getByRole('term')).toHaveText(['Ticket (org.example.gone)']);
  await expect(leftovers.getByRole('definition')).toHaveText(['T-9']);
});

for (const theme of THEMES) {
  test(`app fields have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await showAllProperties(page);
    await expect(page.getByRole('group', { name: 'Fields from Files' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
