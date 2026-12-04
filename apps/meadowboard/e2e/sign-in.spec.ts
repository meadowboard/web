import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass,
// and the worker's "ready to work offline" announcement would race the ones checked here.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'member',
};
const PROJECT = {
  id: '01938a00-0000-7000-8000-0000000000p1',
  key: 'SRV',
  name: 'From the server',
  visibility: 'workspace',
  archived_at: null,
  version: 1,
};
const SNAPSHOT = {
  seq: 3,
  projects: [PROJECT],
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

/** A fake server: signed out until a code is verified, then serving one project. */
async function fakeServer(page: Page) {
  let signedIn = false;
  const requests: { path: string; body: unknown }[] = [];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postData();
    requests.push({ path: url.pathname, body: body ? JSON.parse(body) : undefined });
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(
          signedIn ? json(200, ME) : json(401, { reason_key: 'problem.unauthorized' }),
        );
      case '/v1/auth/email-code':
        return route.fulfill(json(202));
      case '/v1/auth/email-code/verify':
        if ((JSON.parse(body ?? '{}') as { code?: string }).code !== 'K7QM-2XPA')
          return route.fulfill(json(400, { reason_key: 'auth.code_invalid' }));
        signedIn = true;
        return route.fulfill(json(200, ME));
      case '/v1/auth/oidc/providers':
        return route.fulfill(json(200, { providers: [{ id: 'kc', name: 'Keycloak' }] }));
      case '/v1/auth/sign-out':
        signedIn = false;
        return route.fulfill(json(204));
      case '/v1/projects':
        return route.fulfill(json(200, { projects: [PROJECT], next_cursor: null }));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 3, heartbeat_seconds: 30 }));
  });
  return requests;
}

test('keyboard only: sign in with an emailed code, then see the server’s projects', async ({
  page,
}) => {
  const requests = await fakeServer(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to Meadowboard' }),
  ).toBeVisible();
  const email = page.getByRole('textbox', { name: 'Email' });
  await expect(email).toBeFocused();
  await page.keyboard.type('jana@example.com');
  await page.keyboard.press('Enter');

  const code = page.getByRole('textbox', { name: 'Sign-in code' });
  await expect(code).toBeFocused();
  await expect(page.getByText('If jana@example.com belongs to this workspace')).toBeVisible();
  await page.keyboard.type('WRONG000');
  await page.keyboard.press('Enter');
  await expect(page.getByText("That code doesn't work.")).toBeVisible();
  await expect(code).toBeFocused();

  await code.fill('');
  await page.keyboard.type('K7QM-2XPA');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Sign in to Meadowboard' })).toBeHidden();
  await expect(page.getByRole('main')).toBeVisible();
  await page.goto('/projects');
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /From the server/ })
      .first(),
  ).toBeVisible();
  expect(requests.filter((r) => r.path.startsWith('/v1/auth/email-code'))).toEqual([
    { path: '/v1/auth/email-code', body: { email: 'jana@example.com' } },
    { path: '/v1/auth/email-code/verify', body: { email: 'jana@example.com', code: 'WRONG000' } },
    { path: '/v1/auth/email-code/verify', body: { email: 'jana@example.com', code: 'K7QM-2XPA' } },
  ]);
});

test('without a server, the app keeps its data on the device and asks no one to sign in', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in to Meadowboard' })).toBeHidden();
});

test('sign out from preferences, and the next start asks to sign in again', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/sign-in');
  await page.getByRole('textbox', { name: 'Email' }).fill('jana@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByRole('textbox', { name: 'Sign-in code' }).fill('K7QM-2XPA');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/preferences');
  const account = page.getByRole('region', { name: 'Account' });
  await expect(account).toContainText('Signed in to');
  await account.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { name: 'Sign in to Meadowboard' })).toBeVisible();
  // The signed-out account's local database is gone.
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await indexedDB.databases()).map((db) => db.name).filter((n) => n?.includes(':')),
      ),
    )
    .toEqual([]);
});

test('offers a passkey and each OIDC provider, and explains a failed OIDC sign-in', async ({
  page,
}) => {
  await fakeServer(page);
  await page.goto('/sign-in?error=auth.oidc_account_exists');
  await expect(page.getByText('An account with this email already exists.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in with Keycloak' })).toHaveAttribute(
    'href',
    '/v1/auth/oidc/kc/start?return_to=%2F',
  );
});

for (const theme of THEMES) {
  test(`sign-in has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/');
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('textbox', { name: 'Email' }).fill('jana@example.com');
    await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
    await expect(page.getByRole('textbox', { name: 'Sign-in code' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
