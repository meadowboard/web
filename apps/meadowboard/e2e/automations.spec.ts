import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const PROJECT = { id: '01938a00-0000-7000-8000-000000000201', key: 'SUP', name: 'Support' };
const WAITING = '01938a00-0000-7000-8000-000000000301';
const base = {
  run_as_actor_id: JANA.id,
  disabled_reason: null,
  last_failure: null,
  version: 1,
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
};
const AUTOMATIONS = [
  {
    ...base,
    id: '01938a00-0000-7000-8000-000000000a01',
    project_id: PROJECT.id,
    name: 'Reopen on reply',
    enabled: true,
    trigger: {
      event: 'comment.created',
      filter: { field: 'assignee', op: 'not_in', value: ['@me'] },
    },
    actions: [{ name: 'setStatus', version: 1, args: { item_id: '@item', status_id: WAITING } }],
  },
  {
    ...base,
    id: '01938a00-0000-7000-8000-000000000a02',
    project_id: null,
    name: 'Flag old work',
    enabled: false,
    trigger: {
      event: 'item.updated',
      filter: { not: { field: 'due_on', op: 'is_set' } },
    },
    actions: [{ name: 'addComment', version: 1, args: { item_id: '@item', body_md: 'Due?' } }],
    disabled_reason: 'failing',
    last_failure: {
      at: new Date(Date.now() - 3_600_000).toISOString(),
      reason_key: 'automation.gave_up',
      action: 0,
    },
  },
];
const CONFIG = {
  config_version: 3,
  settings: { default_locale: 'en', timezone: 'UTC', week_starts_on: 'monday' },
  projects: [
    {
      project: PROJECT,
      statuses: [{ id: WAITING, name: 'Waiting on us', category: 'todo' }],
      labels: [],
      cycles: [],
      releases: [],
      member_actor_ids: [JANA.id],
    },
  ],
  teams: [],
  views: [],
  fields: [],
  automations: AUTOMATIONS,
  apps: [],
};

async function fakeServer(page: Page) {
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    switch (new URL(route.request().url()).pathname) {
      case '/v1/config':
        return route.fulfill(json(200, CONFIG));
      case '/v1/me':
        return route.fulfill(json(200, { actor: JANA, scopes: [], role: 'member' }));
      case '/v1/sync/snapshot':
        return route.fulfill(
          json(200, {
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
}

async function openAutomations(page: Page, path = '/automations') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Automations' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Reopen on reply' })).toBeVisible();
}

test('each rule reads as a sentence, and a failing one says why', async ({ page }) => {
  await fakeServer(page);
  await openAutomations(page);
  const reopen = page.locator('.rule', { hasText: 'Reopen on reply' });
  await expect(reopen.locator('.sentence')).toHaveText(
    'When a comment is added, if assignee is not the person who triggered it: set status to Waiting on us.',
  );
  await expect(reopen).toContainText('Runs for Jana');
  const failing = page.locator('.rule', { hasText: 'Flag old work' });
  await expect(failing).toContainText('Turned off after repeated failures.');
  await expect(failing).toContainText(
    'Last run failed: The server kept failing to run it and gave up.',
  );
  await expect(failing).toContainText('1 hour ago');
});

test('keyboard only: open a custom condition and narrow to a project', async ({ page }) => {
  await fakeServer(page);
  await openAutomations(page);
  const summary = page.getByText('Show the condition');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.custom pre')).toContainText('"is_set"');
  await page.goto('/automations?project=SUP');
  await expect(page.getByRole('heading', { level: 3, name: 'Flag old work' })).toHaveCount(0);
  await page.getByRole('link', { name: 'All automations' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 3, name: 'Flag old work' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`automations have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openAutomations(page);
    await expectNoAxeViolations(page);
  });
}

test('automations are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/automations?locale=en-XA');
  await expect(page.locator('.rule')).toHaveCount(2);
  const untranslated = await page.locator('main').evaluate((root) => {
    const found: string[] = [];
    // A sentence holds chips of workspace data, so it is checked as a whole.
    for (const sentence of root.querySelectorAll('.sentence')) {
      const text = sentence.textContent?.trim() ?? '';
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || parent?.closest('[translate="no"], nav, .sentence, time')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
