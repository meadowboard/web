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
  labels: [{ id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' }],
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

const TEMPLATES = [
  {
    id: 't1',
    project_id: 'p1',
    name: 'Bug report',
    title: 'Bug: ',
    body_md: '## Steps to reproduce',
    priority: 2,
    estimate: null,
    status_id: null,
    assignee_actor_id: 'me',
    label_ids: ['l1'],
    version: 1,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
];

async function fakeServer(page: Page) {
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
    if (path === '/v1/projects/p1/templates')
      return route.fulfill(json(200, { templates: TEMPLATES }));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  const sent: { type: string; mutation?: { name: string; args: Record<string, unknown> } }[] = [];
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
    socket.onMessage((message) => sent.push(JSON.parse(String(message))));
  });
  return sent;
}

const dialog = (page: Page) => page.getByRole('dialog', { name: /New item/ });

async function openNewItem(page: Page) {
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'New item' }).click();
  await expect(dialog(page)).toBeVisible();
}

test('keyboard only: start a new item from a template', async ({ page }) => {
  const sent = await fakeServer(page);
  await openNewItem(page);
  const template = dialog(page).getByRole('combobox', { name: 'Template' });
  await expect(template).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(template).toBeFocused();
  await template.selectOption('Bug report');
  await expect(page.getByRole('status')).toHaveText('Filled in from the template Bug report.');
  const title = dialog(page).getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('Bug: ');
  await expect(dialog(page).getByRole('textbox', { name: 'Description' })).toHaveValue(
    '## Steps to reproduce',
  );
  await expect(dialog(page).getByRole('checkbox', { name: 'Bug' })).toBeChecked();
  await title.focus();
  await page.keyboard.press('End');
  await page.keyboard.type('export is empty');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect
    .poll(() => sent.find((m) => m.mutation?.name === 'createItem')?.mutation?.args)
    .toMatchObject({
      title: 'Bug: export is empty',
      body_md: '## Steps to reproduce',
      priority: 2,
      assignee_actor_id: 'me',
      label_ids: ['l1'],
    });
});

for (const theme of THEMES) {
  test(`new item with templates has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openNewItem(page);
    await dialog(page).getByRole('combobox', { name: 'Template' }).selectOption('Bug report');
    await expect(dialog(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Bug: ');
    await expectNoAxeViolations(page);
  });
}
