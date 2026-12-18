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

type SentMutation = {
  client_mutation_id: string;
  name: string;
  args: Record<string, unknown>;
  base?: Record<string, unknown>;
};

/** A fake server that answers the first change with a conflict and applies the rest. */
async function conflictingServer(page: Page) {
  const mutations: SentMutation[] = [];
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
      mutations.push(message.mutation);
      const first = mutations.length === 1;
      socket.send(
        JSON.stringify({
          type: 'result',
          client_mutation_id: message.mutation.client_mutation_id,
          result: first
            ? { status: 'conflict', current: { title: 'Leaking tap' } }
            : { status: 'applied', seq: mutations.length + 1 },
        }),
      );
    });
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

test('keyboard only: apply a change anyway after someone else changed the item first', async ({
  page,
}) => {
  const mutations = await conflictingServer(page);
  await page.goto('/projects/WEB/items/i1');
  await expect(page.getByRole('heading', { level: 1, name: 'Leaking tap' })).toBeAttached();
  await page.keyboard.press('e');
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type(' in the kitchen');
  await page.keyboard.press('Enter');

  // The server kept its value, so the title goes back, and the toast says why.
  await expect(page.getByText('Someone changed this just before you')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Leaking tap' })).toBeAttached();
  await expectNoAxeViolations(page);
  const applyAnyway = page.getByRole('button', { name: 'Apply mine anyway' });
  await applyAnyway.focus();
  await page.keyboard.press('Enter');

  await expect(
    page.getByRole('heading', { level: 1, name: 'Leaking tap in the kitchen' }),
  ).toBeAttached();
  await expect(applyAnyway).toHaveCount(0);
  await expect.poll(() => mutations.length).toBe(2);
  const [first, again] = mutations;
  expect(first?.base).toEqual({ item_version: 3 });
  // Sent again with the same change, but without the base, so the server applies it.
  expect(again?.name).toBe(first?.name);
  expect(again?.args).toEqual(first?.args);
  expect(again?.base).toBeUndefined();
  expect(again?.client_mutation_id).not.toBe(first?.client_mutation_id);
});
