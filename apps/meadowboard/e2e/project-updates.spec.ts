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

type Update = { id: string; author_actor_id: string; health: string; body_md: string };

/** A fake server that keeps the project's updates, newest first. */
async function fakeServer(page: Page) {
  const updates: Update[] = [
    {
      id: '0193f000-0000-7000-8000-000000000001',
      author_actor_id: 'a2',
      health: 'on_track',
      body_md: 'Kick-off went well. **Design** starts next week.',
    },
  ];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  const full = (update: Update) => ({
    ...update,
    project_id: 'p1',
    on_behalf_of_actor_id: null,
    created_at: '2026-12-01T10:00:00Z',
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(
        json(200, {
          projects: PROJECTS,
          latest_updates: updates.slice(0, 1).map(full),
          next_cursor: null,
        }),
      );
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/projects/p1/updates')
      return route.fulfill(json(200, { updates: updates.map(full), next_cursor: null }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as {
        name: string;
        args: { update_id: string; health: string; body_md: string };
      };
      if (mutation.name === 'postProjectUpdate')
        updates.unshift({
          id: mutation.args.update_id,
          author_actor_id: 'me',
          health: mutation.args.health,
          body_md: mutation.args.body_md,
        });
      if (mutation.name === 'deleteProjectUpdate') {
        const at = updates.findIndex((u) => u.id === mutation.args.update_id);
        if (at >= 0) updates.splice(at, 1);
      }
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: post an update with a health, then delete it', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/updates');
  await expect(page.getByRole('heading', { level: 1, name: 'Updates' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'On track by Petr' })).toBeVisible();

  // Pick a health with the arrow keys, then write the update.
  await page.getByRole('radio', { name: 'On track' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'At risk' })).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('textbox', { name: 'What happened, and what comes next?' }),
  ).toBeFocused();
  await page.keyboard.type('Waiting on the legal review.');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Post update' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Posted the update.');
  await expect(page.locator('article h3')).toHaveText(['At risk by Jana', 'On track by Petr']);

  await page.getByRole('button', { name: /^Delete the update by Jana/ }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete this update?' });
  await expect(dialog.getByRole('button', { name: 'Keep update' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Delete update' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Deleted the update.');
  await expect(page.locator('article h3')).toHaveText(['On track by Petr']);
  await expect(page.getByRole('heading', { level: 2, name: 'Earlier updates' })).toBeFocused();
});

test("the project list shows the newest update's health", async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects');
  await expect(page.locator('main .project-row').first()).toContainText('On track');
});

for (const theme of THEMES) {
  test(`the updates page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/updates');
    await expect(page.getByRole('heading', { level: 3, name: 'On track by Petr' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
