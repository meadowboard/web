import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'member',
};
const SNAPSHOT = {
  seq: 1,
  projects: [],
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
  actors: [ME.actor],
};
const REQUEST = {
  id: '01938a00-0000-7000-8000-0000000000r1',
  client: {
    client_id: 'https://desk.example.org/client.json',
    name: 'Desk assistant',
    client_host: 'desk.example.org',
    logo_uri: null,
    kind: 'metadata_document',
  },
  redirect_host: 'localhost',
  scopes: ['items:read', 'items:write', 'comments:write'],
  resource: 'https://localhost/mcp',
  expires_at: '2030-01-01T10:10:00Z',
};
const CALLBACK = '/oauth-done';

/** A fake signed-in server with one pending authorization request. */
async function fakeServer(page: Page) {
  const decisions: { path: string; body: unknown }[] = [];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postData();
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/agents':
        return route.fulfill(
          json(200, {
            agents: [
              {
                actor: {
                  id: '01938a00-0000-7000-8000-0000000000g1',
                  kind: 'agent',
                  display_name: 'Triage bot',
                },
                status: 'active',
                details: { owner_actor_id: ME.actor.id },
              },
            ],
            next_cursor: null,
          }),
        );
      case `/v1/oauth/requests/${REQUEST.id}`:
        return route.fulfill(json(200, REQUEST));
      case `/v1/oauth/requests/${REQUEST.id}/approve`:
      case `/v1/oauth/requests/${REQUEST.id}/deny`:
        decisions.push({ path: url.pathname, body: body ? JSON.parse(body) : undefined });
        return route.fulfill(json(200, { redirect_to: `${url.origin}${CALLBACK}?code=mbc_x` }));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.route(`**${CALLBACK}**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<title>Done</title><p>Done</p>',
    }),
  );
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return decisions;
}

const consent = (page: Page) =>
  page.goto(`/authorize?request=${REQUEST.id}`).then(() =>
    expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Let Desk assistant use Meadowboard for you?',
      }),
    ).toBeVisible(),
  );

test('keyboard only: untick a permission, pick an agent and allow', async ({ page }) => {
  const decisions = await fakeServer(page);
  await consent(page);
  const items = page.getByRole('checkbox', { name: /Create and change items/ });
  await items.focus();
  await page.keyboard.press('Space');
  await expect(items).not.toBeChecked();

  // Radios move with the arrow keys; the existing agent follows "A new agent".
  await page.getByRole('radio', { name: 'A new agent' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Triage bot' })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Name of the new agent' })).toBeHidden();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Allow access' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${CALLBACK}\\?code=mbc_x$`));
  expect(decisions).toEqual([
    {
      path: `/v1/oauth/requests/${REQUEST.id}/approve`,
      body: {
        scopes: ['items:read', 'comments:write'],
        agent_id: '01938a00-0000-7000-8000-0000000000g1',
      },
    },
  ]);
});

test('deny sends the person back without access', async ({ page }) => {
  const decisions = await fakeServer(page);
  await consent(page);
  await page.getByRole('button', { name: 'Deny' }).click();
  await expect(page).toHaveURL(new RegExp(CALLBACK));
  expect(decisions.map((d) => d.path)).toEqual([`/v1/oauth/requests/${REQUEST.id}/deny`]);
});

test('an unknown request says it is no longer valid', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/authorize?request=nope');
  await expect(
    page.getByRole('heading', { level: 1, name: 'This request is no longer valid' }),
  ).toBeVisible();
});

for (const theme of THEMES) {
  test(`the consent page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await consent(page);
    await expectNoAxeViolations(page);
    // With the errors showing too.
    for (const box of await page.getByRole('checkbox').all()) await box.uncheck();
    await page.getByRole('textbox', { name: 'Name of the new agent' }).fill('');
    await page.getByRole('button', { name: 'Allow access' }).click();
    await expect(page.getByText('Choose at least one thing it may do.')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('the consent page is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/authorize?request=${REQUEST.id}&locale=en-XA`);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  const untranslated = await main.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], script, style')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
