import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'admin',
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
const STAFF = {
  id: '01938a00-0000-7000-8000-00000000e001',
  source: 'workspace',
  name: 'Staff login',
  issuer: 'https://login.example.com/realms/staff',
  client_id: 'meadowboard',
  has_client_secret: true,
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
};
const SERVER = {
  ...STAFF,
  id: '01938a00-0000-7000-8000-00000000e002',
  source: 'deployment',
  name: 'Company SSO',
  issuer: 'https://sso.example.com',
  has_client_secret: false,
};

/** A fake server where Jana is an admin and the workspace has one provider of its own. */
async function fakeServer(page: Page) {
  const writes: { method: string; path: string; body: unknown }[] = [];
  let providers: Record<string, unknown>[] = [SERVER, STAFF];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname.startsWith('/v1/oidc-providers')) {
      const body =
        method === 'POST' || method === 'PUT' ? route.request().postDataJSON() : undefined;
      if (method !== 'GET') writes.push({ method, path: url.pathname, body });
      const id = url.pathname.split('/')[3];
      if (method === 'GET')
        return route.fulfill(
          json(200, { providers, redirect_uri: 'https://acme.example/v1/auth/oidc/callback' }),
        );
      if (method === 'DELETE') {
        providers = providers.filter((p) => p.id !== id);
        return route.fulfill({ status: 204 });
      }
      const saved = {
        ...STAFF,
        id: id ?? '01938a00-0000-7000-8000-00000000e003',
        name: body.name,
        issuer: body.issuer,
        client_id: body.client_id,
        has_client_secret:
          typeof body.client_secret === 'string' ||
          (method === 'PUT' && body.client_secret === undefined),
        updated_at: '2026-12-05T08:00:00Z',
      };
      providers = [...providers.filter((p) => p.id !== saved.id), saved];
      return route.fulfill(json(method === 'POST' ? 201 : 200, saved));
    }
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return writes;
}

async function openPage(page: Page, query = '') {
  await page.goto('/sign-in-providers' + query);
  await expect(page.getByText('https://login.example.com/realms/staff')).toBeVisible();
}

test('keyboard only: add a provider', async ({ page }) => {
  const writes = await fakeServer(page);
  await openPage(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Single sign-on' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a provider' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Add a sign-in provider' });
  await expect(dialog.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.type('Contractors');
  await dialog.getByLabel('Issuer', { exact: true }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('https://idp.example.org');
  await dialog.getByLabel('Client ID', { exact: true }).focus();
  await page.keyboard.type('mb');
  await dialog.getByLabel('Client secret', { exact: true }).focus();
  await page.keyboard.type('s3cret');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 3, name: 'Contractors' })).toBeFocused();
  expect(writes).toEqual([
    {
      method: 'POST',
      path: '/v1/oidc-providers',
      body: {
        name: 'Contractors',
        issuer: 'https://idp.example.org',
        client_id: 'mb',
        client_secret: 's3cret',
      },
    },
  ]);
});

test('keyboard only: rename a provider keeping its secret, then remove it', async ({ page }) => {
  const writes = await fakeServer(page);
  await openPage(page);
  await page.getByRole('button', { name: 'Change Staff login' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change the sign-in provider' });
  await expect(dialog.getByText('Leave empty to keep the stored secret.')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Staff');
  await dialog.getByRole('button', { name: 'Check and save' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(writes.at(-1)?.body).toEqual({
    name: 'Staff',
    issuer: STAFF.issuer,
    client_id: 'meadowboard',
  });

  await page.getByRole('button', { name: 'Remove Staff' }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Remove Staff?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('None yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: "This workspace's providers" })).toBeFocused();
  expect(writes.at(-1)).toMatchObject({ method: 'DELETE', path: `/v1/oidc-providers/${STAFF.id}` });
});

test('the workspace menu links to single sign-on', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/models');
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('link', { name: 'Single sign-on' })
    .click();
  await expect(page).toHaveURL(/\/sign-in-providers$/);
});

for (const theme of THEMES) {
  test(`single sign-on has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openPage(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Change Staff login' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('single sign-on is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await openPage(page, '?locale=en-XA');
  const untranslated = await page.locator('main').evaluate((root) => {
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
