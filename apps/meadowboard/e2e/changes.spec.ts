import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const AGENT = {
  id: '01938a00-0000-7000-8000-0000000000b1',
  kind: 'agent',
  display_name: 'Setup agent',
};
const PETR = { id: '01938a00-0000-7000-8000-0000000000a2', kind: 'human', display_name: 'Petr' };
const PROJECT = { id: '01938a00-0000-7000-8000-000000000201', key: 'WEB', name: 'Website' };
const ME = { actor: JANA, scopes: [], role: 'admin' };
const SNAPSHOT = {
  seq: 1,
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
  actors: [JANA, PETR, AGENT],
};
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const SUPPORT = {
  id: '01938a00-0000-7000-8000-000000000c01',
  title: 'Set up a support desk',
  rationale_md: 'Support wants **one place** for customer tickets.',
  author_actor_id: AGENT.id,
  on_behalf_of_actor_id: PETR.id,
  status: 'open',
  steps: [
    {
      name: 'createLabel',
      version: 1,
      args: { label_id: 'l1', project_id: PROJECT.id, name: 'Billing' },
    },
    {
      name: 'updateWorkspaceSettings',
      version: 1,
      args: { fields: { timezone: 'Europe/Prague' } },
    },
  ],
  aliases: {},
  applied_by_actor_id: null,
  applied_at: null,
  applied_config_version: null,
  reverts_change_set_id: null,
  inverse_steps: null,
  created_at: minutesAgo(5),
  updated_at: minutesAgo(5),
  version: 1,
};
const PRIORITY = {
  ...SUPPORT,
  id: '01938a00-0000-7000-8000-000000000c02',
  title: 'Add a priority field',
  rationale_md: null,
  status: 'applied',
  applied_by_actor_id: JANA.id,
  applied_at: minutesAgo(60),
};
const SCHEMA = {
  kinds: [
    { kind: 'label', mutations: [{ name: 'createLabel', reasons: [] }] },
    { kind: 'settings', mutations: [{ name: 'updateWorkspaceSettings', reasons: [] }] },
  ],
};

const PREVIEW = {
  change_set_id: SUPPORT.id,
  config_version: 7,
  ok: false,
  steps: [
    {
      index: 0,
      name: 'createLabel',
      status: 'rejected',
      reason_key: 'label.name_taken',
      detail: null,
      irreversible: false,
      items_affected: 0,
      effects: [],
    },
    {
      index: 1,
      name: 'updateWorkspaceSettings',
      status: 'ok',
      reason_key: null,
      detail: null,
      irreversible: false,
      items_affected: 0,
      effects: [
        {
          type: 'settings.updated',
          subject: { kind: 'settings', id: 'w' },
          payload: { settings: {}, changes: { timezone: { from: 'UTC', to: 'Europe/Prague' } } },
        },
      ],
    },
  ],
};

async function fakeServer(page: Page) {
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v1/change-sets') {
      const status = url.searchParams.get('status');
      const sets = status === 'open' ? [SUPPORT] : status === 'applied' ? [PRIORITY] : [];
      return route.fulfill(json(200, { change_sets: sets, next_cursor: null }));
    }
    if (url.pathname === `/v1/change-sets/${SUPPORT.id}/preview`)
      return route.fulfill(json(200, PREVIEW));
    for (const set of [SUPPORT, PRIORITY])
      if (url.pathname === `/v1/change-sets/${set.id}`) return route.fulfill(json(200, set));
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/config/schema':
        return route.fulfill(json(200, SCHEMA));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

async function openChanges(page: Page, path = '/changes') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
  await expect(page.getByRole('tab', { selected: true })).toBeVisible();
}

test('the sidebar leads to changes and counts what waits for review', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/');
  const link = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /Changes/ });
  await expect(link).toHaveAccessibleName('Changes 1 waiting for review');
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
});

test('keyboard only: switch tabs and open a change set', async ({ page }) => {
  await fakeServer(page);
  await openChanges(page);
  await expect(page.getByRole('tab', { name: 'Waiting (1)' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Waiting (1)' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Applied' })).toBeFocused();
  await expect(page).toHaveURL(/status=applied/);
  await expect(page.getByText('Applied by Jana')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Nothing discarded')).toBeVisible();
  await page.keyboard.press('Home');
  const row = page.getByRole('link', { name: /Set up a support desk/ });
  await expect(row).toContainText('Setup agent for Petr · 2 changes · 5 minutes ago');
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up a support desk' }),
  ).toBeVisible();
  await expect(page.getByText('Waiting for review', { exact: true })).toBeVisible();
  await expect(page.getByText('Adds 1 label. Changes 1 workspace setting.')).toBeVisible();
  await expect(page.locator('del', { hasText: 'UTC' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Labels, 1 change' })).toBeVisible();
  await page.getByRole('link', { name: 'Changes', exact: true }).last().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
});

test('keyboard only: jump to a step that cannot be applied', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/changes/${SUPPORT.id}`);
  const problems = page.getByRole('group', { name: '1 step can’t be applied' });
  await expect(problems).toContainText('The project already has a label with this name.');
  await expect(page.locator('.decision').getByRole('status')).toHaveText(
    '1 step can’t be applied. Remove it or discard the change set.',
  );
  await problems.getByRole('link', { name: 'Billing' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.mb-diff__subject :focus')).toHaveText('Billing');
});

for (const theme of THEMES) {
  test(`changes have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openChanges(page);
    await expect(page.getByText('Set up a support desk')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto(`/changes/${SUPPORT.id}`);
    await expect(page.getByRole('heading', { name: 'Labels, 1 change' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

async function untranslated(page: Page): Promise<string[]> {
  return page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || parent?.closest('[translate="no"], script, style')) continue;
      // Entry names and values are workspace data.
      if (parent?.matches('.mb-diff__subject, .mb-diff__changes ins, .mb-diff__changes del'))
        continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
}

test('changes are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/changes?locale=en-XA');
  await expect(page.getByText('Set up a support desk')).toBeVisible();
  expect(await untranslated(page)).toEqual([]);
  await page.goto(`/changes/${SUPPORT.id}?locale=en-XA`);
  await expect(page.locator('.mb-diff')).toBeVisible();
  expect(await untranslated(page)).toEqual([]);
});
