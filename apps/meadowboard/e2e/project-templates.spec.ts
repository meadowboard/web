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

type Template = { id: string; name: string; title: string; priority: number; label_ids: string[] };

async function fakeServer(page: Page) {
  const templates: Template[] = [
    { id: 't1', name: 'Bug report', title: 'Bug:', priority: 2, label_ids: ['l1'] },
  ];
  const full = (template: Template) => ({
    project_id: 'p1',
    body_md: '',
    estimate: null,
    status_id: null,
    assignee_actor_id: null,
    version: 1,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...template,
  });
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
      return route.fulfill(json(200, { templates: templates.map(full) }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as {
        name: string;
        args: Template & { item_template_id: string };
      };
      if (mutation.name === 'createItemTemplate')
        templates.push({ ...mutation.args, id: mutation.args.item_template_id });
      if (mutation.name === 'deleteItemTemplate') {
        const at = templates.findIndex((x) => x.id === mutation.args.item_template_id);
        if (at >= 0) templates.splice(at, 1);
      }
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

const templates = (page: Page) => page.getByRole('main').getByRole('region', { name: 'Templates' });

test('keyboard only: create a template, then delete one', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/settings');
  await expect(templates(page).getByRole('listitem')).toHaveCount(1);

  await templates(page).getByRole('button', { name: 'New template' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New template' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Release checklist');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('Release');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Description' })).toBeFocused();
  await page.keyboard.type('- [ ] Write the notes');
  await dialog.getByRole('combobox', { name: 'Priority' }).selectOption('High');
  await dialog.getByRole('checkbox', { name: 'Bug' }).focus();
  await page.keyboard.press('Space');
  await dialog.getByRole('button', { name: 'Create template' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Created the template Release checklist.');
  await expect(templates(page).getByRole('listitem')).toHaveCount(2);

  await templates(page)
    .getByRole('button', { name: 'Actions for the template Bug report' })
    .focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete the template Bug report?' });
  await expect(confirm.getByRole('button', { name: 'Keep template' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Deleted the template Bug report.');
  await expect(templates(page).getByRole('listitem')).toHaveText([/^Release checklist/]);
});

for (const theme of THEMES) {
  test(`templates settings have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/settings');
    await expect(templates(page).getByRole('listitem')).toHaveCount(1);
    await expectNoAxeViolations(page);
    await templates(page).getByRole('button', { name: 'New template' }).click();
    await expect(page.getByRole('dialog', { name: 'New template' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
