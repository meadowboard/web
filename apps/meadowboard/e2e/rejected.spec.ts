import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const SNAPSHOT = {
  seq: 1,
  projects: [{ id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null }],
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
    { id: 'i1', project_id: 'p1', number: 1, title: 'Leaking tap', status_id: 's1', version: 3 },
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

type SentMutation = { client_mutation_id: string; name: string };

/** A fake server that refuses every change. */
async function refusingServer(page: Page) {
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.onMessage((data) => {
      const message = JSON.parse(String(data)) as { type: string; mutation?: SentMutation };
      if (message.type !== 'mutation' || !message.mutation) return;
      socket.send(
        JSON.stringify({
          type: 'result',
          client_mutation_id: message.mutation.client_mutation_id,
          result: { status: 'rejected', reason_key: 'permission.denied' },
        }),
      );
    });
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('a refused change marks its row until the toast is closed', async ({ page }) => {
  await refusingServer(page);
  await page.goto('/projects/WEB');
  const link = page.getByRole('link', { name: 'Leaking tap' });
  await link.focus();
  // I assigns the item to the person signed in; the server refuses it.
  await page.keyboard.press('i');
  const row = page.locator('li.row[data-item-id="i1"]');
  await expect(row).toHaveAttribute('data-rejected', '');
  await expect(row).toHaveCSS('background-image', /linear-gradient/);
  await expect(page.getByText('You may not make this change.')).toBeVisible();
  // The sync state lists it too, while the toast shows.
  const refused = page.locator('header .sync-state').getByRole('button', {
    name: '1 change not applied',
  });
  await refused.focus();
  await page.keyboard.press('Enter');
  await expect(refused).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('header .sync-state .refused li')).toHaveCount(1);
  await expectNoAxeViolations(page);
  const toasts = page.getByRole('region', { name: 'Notifications' });
  await toasts.locator('.mb-toast--error').getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Enter');
  await expect(row).not.toHaveAttribute('data-rejected');
  await expect(page.locator('header .sync-state')).toHaveText('Up to date');
});
