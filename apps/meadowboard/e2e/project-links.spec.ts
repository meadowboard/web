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

type Link = { id: string; url: string; title: string };

/** A fake server that keeps the project's links, oldest first. */
async function fakeServer(page: Page) {
  const links: Link[] = [
    {
      id: '0193f000-0000-7000-8000-000000000001',
      url: 'https://design.example.com/f/42',
      title: 'Design file',
    },
  ];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  const full = (link: Link) => ({
    ...link,
    project_id: 'p1',
    created_by_actor_id: 'me',
    created_at: '2026-12-01T10:00:00Z',
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/projects/p1/updates')
      return route.fulfill(json(200, { updates: [], next_cursor: null }));
    if (path === '/v1/projects/p1/links')
      return route.fulfill(json(200, { links: links.map(full) }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as {
        name: string;
        args: { link_id: string; url: string; title: string };
      };
      if (mutation.name === 'addProjectLink')
        links.push({
          id: mutation.args.link_id,
          url: mutation.args.url,
          title: mutation.args.title,
        });
      if (mutation.name === 'removeProjectLink') {
        const at = links.findIndex((l) => l.id === mutation.args.link_id);
        if (at >= 0) links.splice(at, 1);
      }
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: add a link to a project, then remove it', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/updates');
  const links = page.getByRole('region', { name: 'Links' });
  await expect(links.getByRole('link')).toHaveText([
    'Design file design.example.com (opens in a new tab)',
  ]);

  await links.getByRole('button', { name: 'Add link' }).focus();
  await page.keyboard.press('Enter');
  await expect(links.getByRole('textbox', { name: 'Address' })).toBeFocused();
  await page.keyboard.type('https://chat.example.com/c/web');
  await page.keyboard.press('Tab');
  await expect(links.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('Team chat');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Added the link Team chat.');
  await expect(links.getByRole('link')).toHaveCount(2);
  await expect(links.getByRole('button', { name: 'Add link' })).toBeFocused();

  await links.getByRole('button', { name: 'Remove the link Design file' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Removed the link Design file.');
  await expect(links.getByRole('link')).toHaveText([/^Team chat/]);
  await expect(links.getByRole('button', { name: 'Remove the link Team chat' })).toBeFocused();
});

test('refuses an address that is not https', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/updates');
  const links = page.getByRole('region', { name: 'Links' });
  await links.getByRole('button', { name: 'Add link' }).click();
  await links.getByRole('textbox', { name: 'Address' }).fill('http://example.com');
  await links.getByRole('textbox', { name: 'Title' }).fill('Site');
  await links.getByRole('button', { name: 'Add link' }).click();
  const address = links.getByRole('textbox', { name: 'Address' });
  await expect(address).toBeFocused();
  await expect(address).toHaveAttribute('aria-invalid', 'true');
});

for (const theme of THEMES) {
  test(`project links have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/updates');
    const links = page.getByRole('region', { name: 'Links' });
    await links.getByRole('button', { name: 'Add link' }).click();
    await expect(links.getByRole('textbox', { name: 'Address' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
