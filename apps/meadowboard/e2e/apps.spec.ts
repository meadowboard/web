import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES, sidebar } from './fixtures.ts';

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
const NOTES = {
  id: '01938a00-0000-7000-8000-0000000000p1',
  manifest_id: 'org.example.notes',
  version: '1.0.0',
  granted_scopes: ['items:read'],
  installed_at: '2026-11-01T08:00:00Z',
  webhook: { url: 'https://notes.example.org/hook', enabled: false },
  manifest_url: 'https://notes.example.org/manifest.json',
  available_update: { version: '2.0.0', added_scopes: ['comments:write'] },
  manifest_problem: null,
};
const SEARCH_NOTES = {
  name: 'notes__search',
  app_id: NOTES.id,
  tool: 'search',
  description: 'Searches the notes linked to items',
  input_schema: { type: 'object' },
};
const FILES_URL = 'https://files.example.com/manifest.json';
const PREVIEW = {
  manifest: {
    id: 'com.example.files',
    version: '1.2.0',
    license: 'MIT',
    publisher: { name: 'Example GmbH', url: 'https://example.com' },
    scopes: ['items:read', 'attachments:write'],
    mcp_tool_prefix: 'files',
    mcp_tools: [{ name: 'search_files' }, { name: 'attach_file' }],
  },
  installed_app_id: null,
};

type Request = { method: string; path: string; body: unknown };

/** A fake server where Jana is an admin and one app is installed. */
async function fakeServer(page: Page) {
  const requests: Request[] = [];
  let apps: unknown[] = [NOTES];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname.startsWith('/v1/apps') && method !== 'GET')
      requests.push({ method, path: url.pathname, body: route.request().postDataJSON() });
    switch (`${method} ${url.pathname}`) {
      case 'GET /v1/me':
        return route.fulfill(json(200, ME));
      case 'GET /v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case 'GET /v1/members':
        return route.fulfill(
          json(200, {
            members: [{ actor: ME.actor, role: 'admin', joined_at: '2026-10-01T08:00:00Z' }],
            next_cursor: null,
          }),
        );
      case 'GET /v1/apps':
        return route.fulfill(json(200, { apps }));
      case 'GET /v1/app-tools':
        return route.fulfill(json(200, { tools: [SEARCH_NOTES] }));
      case 'POST /v1/apps/manifest-preview':
        return route.fulfill(json(200, PREVIEW));
      case 'POST /v1/apps':
        apps = [
          ...apps,
          { ...NOTES, id: 'p2', manifest_id: 'com.example.files', available_update: null },
        ];
        return route.fulfill(
          json(201, {
            app_id: 'p2',
            webhook_secret: { secret: 'whsec_example' },
            oauth_client: { client_id: 'c2', client_secret: 'mbcs_example' },
          }),
        );
      case `POST /v1/apps/${NOTES.id}/update`:
        return route.fulfill(
          json(200, {
            ...NOTES,
            version: '2.0.0',
            granted_scopes: ['items:read', 'comments:write'],
            available_update: null,
          }),
        );
      case `POST /v1/apps/${NOTES.id}/webhook/enable`:
        return route.fulfill({ status: 204 });
      case `POST /v1/apps/${NOTES.id}/webhook/secret`:
        return route.fulfill(
          json(200, {
            secret: 'whsec_rotated',
            previous_secret_expires_at: '2026-12-06T08:00:00Z',
          }),
        );
      case `DELETE /v1/apps/${NOTES.id}`:
        apps = apps.filter((a) => a !== NOTES);
        return route.fulfill({ status: 204 });
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return requests;
}

async function openApps(page: Page) {
  await page.goto('/apps');
  await expect(page.getByRole('heading', { level: 1, name: 'Apps' })).toBeVisible();
  await expect(page.getByText('org.example.notes')).toBeVisible();
}

test('the sidebar leads to apps', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects');
  await (await sidebar(page)).getByRole('link', { name: 'Settings', exact: true }).click();
  await (await settingsNav(page)).getByRole('link', { name: 'Apps' }).click();
  await expect(page).toHaveURL(/\/apps$/);
  await expect(page.getByText('org.example.notes')).toBeVisible();
});

test('an app lists the tools it gives agents', async ({ page }) => {
  await fakeServer(page);
  await openApps(page);
  const summary = page.locator('summary', { hasText: 'Gives agents 1 tool' });
  await summary.focus();
  await page.keyboard.press('Enter');
  const tools = page.getByRole('list', { name: 'Gives agents 1 tool' });
  await expect(tools.getByRole('listitem')).toHaveText([
    /notes__search\s*Searches the notes linked to items/,
  ]);
});

test('keyboard only: check a manifest and install the app', async ({ page }) => {
  const requests = await fakeServer(page);
  await openApps(page);
  await page.getByLabel('Manifest address').focus();
  await page.keyboard.type(FILES_URL);
  await page.keyboard.press('Enter');
  const name = page.getByRole('heading', { name: 'com.example.files' });
  await expect(name).toBeFocused();
  await expect(page.getByText('By Example GmbH, version 1.2.0, MIT')).toBeVisible();
  await expect(
    page.getByText('Gives agents 2 tools: files__search_files and files__attach_file.'),
  ).toBeVisible();

  await page.getByRole('checkbox', { name: 'Add and remove attachments' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Install app', exact: true }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Secrets for com.example.files' });
  await expect(dialog.getByText('mbcs_example')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused();
  expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
    ['POST', '/v1/apps/manifest-preview', { manifest_url: FILES_URL }],
    ['POST', '/v1/apps', { manifest_url: FILES_URL, granted_scopes: ['items:read'] }],
  ]);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '2 installed apps' })).toBeFocused();
});

test('keyboard only: apply an update and uninstall an app', async ({ page }) => {
  const requests = await fakeServer(page);
  await openApps(page);
  await page
    .getByRole('button', {
      name: 'Allow and update org.example.notes to version 2.0.0',
    })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Version 2.0.0, installed')).toBeVisible();
  await expect(page.getByRole('status')).toContainText(
    'Updated org.example.notes to version 2.0.0.',
  );

  await page.getByRole('button', { name: 'Uninstall org.example.notes' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Uninstall org.example.notes?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No apps are installed yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: '0 installed apps' })).toBeFocused();
  expect(requests.map((r) => [r.method, r.path])).toEqual([
    ['POST', `/v1/apps/${NOTES.id}/update`],
    ['DELETE', `/v1/apps/${NOTES.id}`],
  ]);
});

test('keyboard only: change what an app may do', async ({ page }) => {
  const requests = await fakeServer(page);
  await openApps(page);
  await page.getByRole('button', { name: 'Change access for org.example.notes' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change what org.example.notes may do' });
  await expect(dialog.getByRole('checkbox', { name: 'See items' })).toBeChecked();
  await dialog.getByRole('checkbox', { name: 'Add and remove attachments' }).focus();
  await page.keyboard.press('Space');
  await dialog.getByRole('button', { name: 'Save access' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
    ['POST', '/v1/apps/manifest-preview', { manifest_url: NOTES.manifest_url }],
    [
      'POST',
      `/v1/apps/${NOTES.id}/update`,
      { granted_scopes: ['items:read', 'attachments:write'] },
    ],
  ]);
});

test('keyboard only: resume deliveries and create a new signing secret', async ({ page }) => {
  const requests = await fakeServer(page);
  await openApps(page);
  await page.getByRole('button', { name: 'Resume deliveries to org.example.notes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sends workspace events to notes.example.org.')).toBeVisible();
  const rotate = page.getByRole('button', { name: 'New signing secret for org.example.notes' });
  await expect(rotate).toBeFocused();

  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', {
    name: 'Create a new signing secret for org.example.notes?',
  });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Create secret' }).focus();
  await page.keyboard.press('Enter');
  const shown = page.getByRole('dialog', { name: 'New signing secret for org.example.notes' });
  await expect(shown).toContainText('whsec_rotated');
  await expect(shown).toContainText('The old secret keeps working until');
  await page.keyboard.press('Escape');
  await expect(shown).toBeHidden();
  await expect(rotate).toBeFocused();
  expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
    ['POST', `/v1/apps/${NOTES.id}/webhook/enable`, null],
    ['POST', `/v1/apps/${NOTES.id}/webhook/secret`, { previous_secret_ttl_seconds: 86400 }],
  ]);
});

for (const theme of THEMES) {
  test(`apps have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openApps(page);
    await page.getByLabel('Manifest address').fill(FILES_URL);
    await page.getByRole('button', { name: 'Check app' }).click();
    await expect(page.getByRole('heading', { name: 'com.example.files' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Install app', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Change access for org.example.notes' }).click();
    await expect(page.getByRole('dialog', { name: /Change what/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New signing secret for org.example.notes' }).click();
    await expect(page.getByRole('dialog', { name: /Create a new signing secret/ })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('apps are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/apps?locale=en-XA');
  await expect(page.getByText('org.example.notes')).toBeVisible();
  await page.locator('input[type="url"]').fill(FILES_URL);
  await page.locator('main form button[type="submit"]').click();
  await expect(page.getByText('com.example.files')).toBeVisible();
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
