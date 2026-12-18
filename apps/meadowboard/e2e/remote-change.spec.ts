import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const AGENT = { id: 'bot', kind: 'agent', display_name: 'Triage' };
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
    { id: 'i2', project_id: 'p1', number: 2, title: 'Broken hinge', status_id: 's1', version: 1 },
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor, AGENT],
};

/** A fake server; `push` sends an event about item i2 from the agent. */
async function server(page: Page) {
  let socket: WebSocketRoute | undefined;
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
  await page.routeWebSocket('**/v1/sync/stream**', (ws) => {
    socket = ws;
    ws.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return {
    async push(title: string, extra: Record<string, unknown> = {}) {
      await expect.poll(() => socket !== undefined).toBe(true);
      socket!.send(
        JSON.stringify({
          type: 'event',
          event: {
            seq: 2,
            id: 'e2',
            type: 'item.updated',
            schema_version: 1,
            workspace_id: 'w',
            occurred_at: '2026-12-19T10:00:00Z',
            actor: { id: AGENT.id, kind: AGENT.kind },
            subject: { kind: 'item', id: 'i2', project_id: 'p1' },
            payload: { changes: { title: { from: 'Broken hinge', to: title }, ...extra } },
          },
        }),
      );
    },
  };
}

for (const theme of THEMES) {
  test(`a row someone else changes fades from their colour, without moving focus (${theme.name})`, async ({
    page,
  }) => {
    await page.emulateMedia(theme.media);
    const fake = await server(page);
    await page.goto('/projects/WEB');
    const first = page.getByRole('link', { name: 'Leaking tap' });
    await first.focus();
    await fake.push('Broken hinge on the shed');
    const row = page.locator('li.row[data-item-id="i2"]');
    await expect(row).toHaveAttribute('data-remote-change', 'agent');
    await expect(row).toContainText('Broken hinge on the shed');
    await expect(first).toBeFocused();
    await expectNoAxeViolations(page);
    await expect(row).not.toHaveAttribute('data-remote-change');
  });
}

test('with reduced motion the row gets a bar on its start edge instead of a fade', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fake = await server(page);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('link', { name: 'Leaking tap' })).toBeVisible();
  await fake.push('Broken hinge on the shed');
  const row = page.locator('li.row[data-item-id="i2"]');
  await expect(row).toHaveAttribute('data-remote-change', 'agent');
  await expect(row).toHaveCSS('animation-name', 'none');
  await expect(row).toHaveCSS('background-image', /linear-gradient/);
});

test('keyboard only: someone else edits the description while it is being edited', async ({
  page,
}) => {
  const fake = await server(page);
  await page.goto('/projects/WEB/items/i2');
  await expect(page.getByRole('heading', { level: 1, name: 'Broken hinge' })).toBeAttached();
  await page.keyboard.press('Control+Shift+E');
  const field = page.getByRole('textbox', { name: 'Description' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Needs a new screw');
  await fake.push('Broken hinge', { body_md: { from: null, to: 'Ordered a hinge' } });
  await expect(
    page.getByText('Triage edited this description while you were typing.'),
  ).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Needs a new screw');
  // Back past the tab panel and the Write tab to the button on the line above them.
  const show = page.getByRole('button', { name: 'Show their version' });
  for (let i = 0; i < 4 && !(await show.evaluate((b) => b === document.activeElement)); i++) {
    await page.keyboard.press('Shift+Tab');
  }
  await expect(show).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(show).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.theirs')).toHaveText('Ordered a hinge');
  await expectNoAxeViolations(page);
});
