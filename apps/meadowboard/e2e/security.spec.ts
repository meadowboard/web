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
  actors: [
    ME.actor,
    { id: '01938a00-0000-7000-8000-0000000000g1', kind: 'agent', display_name: 'Triage bot' },
  ],
};
const SESSIONS = [
  {
    id: '01938a00-0000-7000-8000-0000000000s1',
    created_at: '2026-12-01T08:00:00Z',
    last_seen_at: '2026-12-04T08:00:00Z',
    expires_at: '2027-01-01T08:00:00Z',
    credential_kind: 'email_code',
    user_agent: 'This browser',
    current: true,
  },
  {
    id: '01938a00-0000-7000-8000-0000000000s2',
    created_at: '2026-11-01T08:00:00Z',
    last_seen_at: '2026-11-20T08:00:00Z',
    expires_at: '2027-01-01T08:00:00Z',
    credential_kind: 'passkey',
    user_agent: 'Phone browser',
    current: false,
  },
];
const CONNECTIONS = [
  {
    id: '01938a00-0000-7000-8000-0000000000c1',
    client: {
      client_id: 'https://desk.example.org/client.json',
      name: 'Desk assistant',
      client_host: 'desk.example.org',
      logo_uri: null,
      kind: 'metadata_document',
    },
    actor_id: '01938a00-0000-7000-8000-0000000000g1',
    scopes: ['items:read', 'comments:write'],
    created_at: '2026-12-01T09:00:00Z',
    last_used_at: '2026-12-03T09:00:00Z',
  },
];

/** A fake signed-in server with two sessions and one connection. */
async function fakeServer(page: Page) {
  const deletes: string[] = [];
  let signedIn = true;
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/v1/me/passkeys/') && route.request().method() === 'DELETE')
      return route.fulfill(json(403, { reason_key: 'auth.reauthentication_required' }));
    if (route.request().method() === 'DELETE') {
      deletes.push(url.pathname);
      if (url.pathname === '/v1/me/sessions') signedIn = false;
      return route.fulfill({ status: 204 });
    }
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(
          signedIn ? json(200, ME) : json(401, { reason_key: 'problem.unauthorized' }),
        );
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/me/sessions':
        return route.fulfill(json(200, { sessions: SESSIONS }));
      case '/v1/me/passkeys':
        return route.fulfill(
          json(200, {
            passkeys: [
              {
                id: '01938a00-0000-7000-8000-0000000000k1',
                name: 'Laptop',
                created_at: '2026-11-01T08:00:00Z',
                last_used_at: null,
              },
            ],
          }),
        );
      case '/v1/auth/email-code':
        return route.fulfill(json(202));
      case '/v1/auth/email-code/verify':
        return route.fulfill(json(200, ME));
      case '/v1/me/connections':
        return route.fulfill(json(200, { connections: CONNECTIONS }));
      case '/v1/auth/oidc/providers':
        return route.fulfill(json(200, { providers: [] }));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return deletes;
}

const section = (page: Page) => page.getByRole('region', { name: 'Sign-ins and connections' });

async function openPreferences(page: Page) {
  await page.goto('/preferences');
  await expect(section(page).getByText('Desk assistant')).toBeVisible();
}

test('keyboard only: end another session and disconnect a client', async ({ page }) => {
  const deletes = await fakeServer(page);
  await openPreferences(page);
  const sessions = section(page).getByRole('list', { name: "Where you're signed in" });
  await expect(sessions.getByRole('listitem')).toHaveCount(2);
  await expect(sessions.getByRole('listitem').first()).toContainText('This device');

  const end = sessions.getByRole('button', { name: /^Sign out of the session last active/ });
  await end.focus();
  await page.keyboard.press('Enter');
  await expect(sessions.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: "Where you're signed in" })).toBeFocused();

  const disconnect = section(page).getByRole('button', { name: 'Disconnect Desk assistant' });
  await expect(section(page)).toContainText('Acts as Triage bot');
  await disconnect.focus();
  await page.keyboard.press('Enter');
  await expect(section(page).getByText('Nothing is connected.')).toBeVisible();
  expect(deletes).toEqual([
    '/v1/me/sessions/01938a00-0000-7000-8000-0000000000s2',
    '/v1/me/connections/01938a00-0000-7000-8000-0000000000c1',
  ]);
});

test('keyboard only: sign out everywhere after confirming', async ({ page }) => {
  const deletes = await fakeServer(page);
  await openPreferences(page);
  await section(page).getByRole('button', { name: 'Sign out everywhere' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Sign out everywhere?' });
  await expect(dialog).toBeVisible();
  // Cancel has focus first, so Enter alone never signs out.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Sign out everywhere' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(deletes).toEqual(['/v1/me/sessions']);
});

test('changing a passkey after a while asks to sign in again, which returns here', async ({
  page,
}) => {
  await fakeServer(page);
  await openPreferences(page);
  await section(page).getByRole('button', { name: 'Remove passkey Laptop' }).click();
  await expect(section(page)).toContainText('needs a sign-in from the last 10 minutes');
  await section(page).getByRole('link', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(/\/sign-in\/again\?return_to=%2Fpreferences$/);
  await expect(page.getByRole('heading', { level: 1, name: "Confirm it's you" })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('textbox', { name: 'Email' }).fill('jana@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByRole('textbox', { name: 'Sign-in code' }).fill('K7QM-2XPA');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/preferences$/);
  await expect(section(page).getByText('Laptop')).toBeVisible();
});

for (const theme of THEMES) {
  test(`sign-ins and connections have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openPreferences(page);
    await expectNoAxeViolations(page);
    await section(page).getByRole('button', { name: 'Sign out everywhere' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('sign-ins and connections are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/preferences?locale=en-XA');
  // Headings are accented here, so find the section by the client's name, which isn't translated.
  const name = page.getByText('Desk assistant');
  await expect(name).toBeVisible();
  const untranslated = await name.evaluate((element) => {
    const root = element.closest('section')!;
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
