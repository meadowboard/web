import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };

/** A fake server with the workspace settings. `role` decides whether Jana may change them. */
async function fakeServer(page: Page, role: 'owner' | 'member' = 'owner') {
  const mutations: { name: string; args: Record<string, unknown> }[] = [];
  let settings = {
    name: null as string | null,
    default_locale: 'en',
    timezone: 'UTC',
    week_starts_on: 'monday',
    version: 1,
    updated_at: '2026-12-01T08:00:00Z',
  };
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/v1/mutations': {
        const body = route.request().postDataJSON() as (typeof mutations)[number];
        mutations.push(body);
        settings = { ...settings, ...(body.args.fields as object), version: settings.version + 1 };
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      }
      case '/v1/config':
        return route.fulfill(json(200, { config_version: settings.version, settings }));
      case '/v1/me':
        return route.fulfill(json(200, { actor: JANA, scopes: [], role }));
      case '/v1/sync/snapshot':
        return route.fulfill(
          json(200, {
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
            actors: [JANA],
            fields: [],
          }),
        );
      case '/v1/change-sets':
        return route.fulfill(json(200, { change_sets: [], next_cursor: null }));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (ws) => {
    ws.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

async function openGeneral(page: Page) {
  await page.goto('/general');
  await expect(page.getByRole('heading', { level: 1, name: 'General' })).toBeVisible();
}

test('without a server, says the settings live there instead of failing to load', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/v1/config') requests.push(request.url());
  });
  await page.goto('/general');
  await expect(page.getByRole('heading', { level: 1, name: 'General' })).toBeVisible();
  await expect(page.getByText('Workspace settings are kept on the server.')).toBeVisible();
  await expect(page.getByText(/could not be loaded/)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('the settings navigation leads to general settings', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/members');
  const nav = await settingsNav(page);
  await nav.getByRole('link', { name: 'General' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'General' })).toBeVisible();
});

test('keyboard only: change the time zone and the first day of the week', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openGeneral(page);
  const zone = page.getByLabel('Time zone');
  await expect(zone).toHaveValue('UTC');
  await zone.focus();
  await zone.selectOption('Europe/Prague');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('First day of the week')).toBeFocused();
  await page.getByLabel('First day of the week').selectOption({ label: 'Sunday' });
  await page.keyboard.press('Tab');
  const save = page.getByRole('button', { name: 'Save settings' });
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Settings saved.');
  expect(mutations).toEqual([
    {
      client_mutation_id: expect.any(String),
      issued_at: expect.any(String),
      version: 1,
      name: 'updateWorkspaceSettings',
      args: { fields: { timezone: 'Europe/Prague', week_starts_on: 'sunday' } },
    },
  ]);
  await expect(save).toHaveAttribute('aria-disabled', 'true');
});

test('keyboard only: name the workspace', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openGeneral(page);
  await expect(page.locator('[data-workspace-name]')).toHaveText(new URL(page.url()).host);
  const name = page.getByRole('textbox', { name: 'Workspace name' });
  await name.focus();
  await page.keyboard.type('Acme support');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Settings saved.');
  expect(mutations.map((m) => m.args)).toEqual([{ fields: { name: 'Acme support' } }]);
  await expect(page.locator('[data-workspace-name]')).toHaveText('Acme support');
  await expect(page).toHaveTitle('General · Acme support');
  await expect(name).toBeFocused();
});

test('members see the settings without changing them', async ({ page }) => {
  await fakeServer(page, 'member');
  await openGeneral(page);
  await expect(page.getByText('Only owners and admins can change these settings.')).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('definition')).toHaveText([
    /^Not named yet\. The address .+ is shown instead\.$/,
    'English',
    'UTC',
    'Monday',
  ]);
});

for (const theme of THEMES) {
  test(`general settings have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openGeneral(page);
    await expect(page.getByLabel('Time zone')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('general settings are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/general?locale=en-XA');
  await expect(page.locator('main select')).toHaveCount(3);
  const untranslated = await page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      // Language, zone and weekday names come from the browser's locale data.
      if (!text || node.parentElement?.closest('[translate="no"], select, nav')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
