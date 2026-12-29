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
  statuses: [],
  labels: [],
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
  actors: [ME.actor, { id: 'a2', kind: 'human', display_name: 'Petr' }],
};

type Doc = {
  id: string;
  project_id: string;
  title: string;
  body_md: string;
  created_by_actor_id: string;
  updated_by_actor_id: string;
  created_at: string;
  updated_at: string;
  version: number;
};

/** A fake server that keeps the project's documents, most recently changed first. */
async function fakeServer(page: Page) {
  const docs: Doc[] = [
    {
      id: '0193f000-0000-7000-8000-000000000001',
      project_id: 'p1',
      title: 'Launch plan',
      body_md: '# Goals\n\nShip the **new site** in March.\n\n- [x] Copy\n- [ ] Design',
      created_by_actor_id: 'a2',
      updated_by_actor_id: 'a2',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-02T10:00:00Z',
      version: 2,
    },
  ];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/projects/p1/documents')
      return route.fulfill(json(200, { documents: docs, next_cursor: null }));
    const one = /^\/v1\/documents\/(.+)$/.exec(path);
    if (one) {
      const found = docs.find((d) => d.id === one[1]);
      return route.fulfill(
        found ? json(200, found) : json(404, { reason_key: 'document.not_found' }),
      );
    }
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const { name, args } = route.request().postDataJSON() as {
        name: string;
        args: Record<string, unknown> & { fields?: Partial<Doc> };
      };
      const now = new Date().toISOString();
      if (name === 'createDocument')
        docs.unshift({
          id: args.document_id as string,
          project_id: 'p1',
          title: args.title as string,
          body_md: (args.body_md as string | undefined) ?? '',
          created_by_actor_id: 'me',
          updated_by_actor_id: 'me',
          created_at: now,
          updated_at: now,
          version: 1,
        });
      const at = docs.findIndex((d) => d.id === args.document_id);
      if (name === 'updateDocument' && at >= 0) {
        const [doc] = docs.splice(at, 1);
        docs.unshift({
          ...doc!,
          ...args.fields,
          updated_by_actor_id: 'me',
          updated_at: now,
          version: doc!.version + 1,
        });
      }
      if (name === 'deleteDocument' && at >= 0) docs.splice(at, 1);
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: write a new document, edit it, then delete it', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'More project actions' }).click();
  await page.getByRole('menuitem', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Launch plan' })).toBeVisible();

  await main.getByRole('button', { name: 'New document' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New document' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('Meeting notes');
  await page.keyboard.press('Enter');

  // The new document opens in the editor, title first.
  await expect(page.getByRole('heading', { level: 1, name: 'Meeting notes' })).toBeVisible();
  await expect(main.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(main.getByRole('textbox', { name: 'Text' })).toBeFocused();
  await page.keyboard.type('## Decisions\n\nWe go with **Meadow**.');
  await page.keyboard.press('Tab');
  await expect(main.getByRole('button', { name: 'Save' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Saved the document.');
  await expect(page.getByRole('heading', { level: 1, name: 'Meeting notes' })).toBeFocused();
  await expect(main.getByRole('heading', { level: 3, name: 'Decisions' })).toBeVisible();
  await expect(main.locator('.body strong')).toHaveText('Meadow');

  await main.getByRole('button', { name: 'Delete' }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Delete the document Meeting notes?' });
  await expect(confirm.getByRole('button', { name: 'Keep document' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Deleted the document Meeting notes.');
  await expect(page.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
  await expect(main.locator('[data-document] a')).toHaveText(['Launch plan']);
});

test('the Documents crumb leads back to the list', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/docs/0193f000-0000-7000-8000-000000000001');
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('listitem')).toHaveText(
    // A phone shows the last two.
    page.viewportSize()!.width < 640
      ? ['Documents', 'Launch plan']
      : ['Projects', 'Website', 'Documents', 'Launch plan'],
  );
  await crumbs.getByRole('link', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the documents pages have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/docs');
    await expect(page.getByRole('main').getByRole('link', { name: 'Launch plan' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('main').getByRole('link', { name: 'Launch plan' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Goals' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('textbox', { name: 'Text' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
