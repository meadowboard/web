import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const PETR = { id: '01938a00-0000-7000-8000-0000000000a2', kind: 'human', display_name: 'Petr' };
const PROJECT = { id: '01938a00-0000-7000-8000-000000000201', key: 'SUP', name: 'Support' };
const WAITING = '01938a00-0000-7000-8000-000000000301';
const CUSTOMER = '01938a00-0000-7000-8000-000000000302';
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
    run_as_actor_id: PETR.id,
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
      statuses: [
        { id: WAITING, name: 'Waiting on us', category: 'todo' },
        { id: CUSTOMER, name: 'Waiting on customer', category: 'in_progress' },
      ],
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

type Mutation = { name: string; args: Record<string, unknown> };

async function fakeServer(
  page: Page,
  options: { role?: string; reject?: Record<string, unknown> } = {},
) {
  const config = structuredClone(CONFIG);
  const mutations: Mutation[] = [];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    switch (new URL(route.request().url()).pathname) {
      case '/v1/config':
        return route.fulfill(json(200, config));
      case '/v1/mutations': {
        const body = route.request().postDataJSON() as Mutation;
        mutations.push({ name: body.name, args: body.args });
        if (options.reject) return route.fulfill(json(422, options.reject));
        if (body.name === 'createAutomation') {
          const { automation_id, ...rest } = body.args;
          config.automations.push({
            ...AUTOMATIONS[0]!,
            ...rest,
            id: automation_id as string,
          } as (typeof config.automations)[number]);
        }
        if (body.name === 'updateAutomation') {
          const automation = config.automations.find((a) => a.id === body.args.automation_id)!;
          Object.assign(automation, body.args.fields, { run_as_actor_id: JANA.id });
          if ((body.args.fields as { enabled?: boolean }).enabled)
            Object.assign(automation, { disabled_reason: null });
        }
        if (body.name === 'deleteAutomation')
          config.automations = config.automations.filter((a) => a.id !== body.args.automation_id);
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      }
      case '/v1/me':
        return route.fulfill(
          json(200, { actor: JANA, scopes: [], role: options.role ?? 'member' }),
        );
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
            actors: [JANA, PETR],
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

async function openAutomations(page: Page, path = '/automations') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Automations' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Reopen on reply' })).toBeVisible();
}

test('without a server, says automations run there instead of failing to load', async ({
  page,
}) => {
  await page.goto('/automations');
  await expect(page.getByRole('heading', { level: 1, name: 'Automations' })).toBeVisible();
  await expect(page.getByText('Automations run on the server.')).toBeVisible();
  await expect(page.getByText(/couldn’t be loaded/)).toHaveCount(0);
});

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

test('keyboard only: the help button beside the heading explains the page', async ({ page }) => {
  await fakeServer(page);
  await openAutomations(page);
  const help = page.getByRole('button', { name: 'About Automations' });
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  const text = page.getByRole('main').getByText(/never changes confidential items/);
  await expect(text).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(text).toHaveCount(0);
  await expect(help).toBeFocused();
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

test('members read rules but cannot change them', async ({ page }) => {
  await fakeServer(page);
  await openAutomations(page);
  await expect(page.getByRole('button', { name: 'New automation' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Options for/ })).toHaveCount(0);
});

test('keyboard only: create a rule that reopens requests on reply', async ({ page }) => {
  const mutations = await fakeServer(page, { role: 'admin' });
  await openAutomations(page);
  await page.getByRole('button', { name: 'New automation' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New automation' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Applies to' }).selectOption({ label: 'Support' });
  await dialog.getByRole('radio', { name: 'An item is created' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('radio', { name: 'A comment is added' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Add condition' }).focus();
  await page.keyboard.press('Enter');
  const what = dialog.getByRole('combobox', { name: 'Condition 1: what to check' });
  await expect(what).toBeFocused();
  await what.selectOption({ label: 'Status' });
  await dialog
    .getByRole('combobox', { name: 'Condition 1: value' })
    .selectOption({ label: 'Waiting on customer' });
  await dialog
    .getByRole('combobox', { name: 'Action 1', exact: true })
    .selectOption({ label: 'Set status' });
  await dialog
    .getByRole('combobox', { name: 'Action 1: value' })
    .selectOption({ label: 'Waiting on us' });
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await expect(name).toHaveValue(
    'When a comment is added, if status is Waiting on customer: set status to Waiting on us.',
  );
  await name.fill('Reopen on reply');
  await dialog.getByRole('button', { name: 'Create automation' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(mutations).toEqual([
    {
      name: 'createAutomation',
      args: {
        automation_id: expect.any(String),
        project_id: PROJECT.id,
        name: 'Reopen on reply',
        trigger: {
          event: 'comment.created',
          filter: { all: [{ field: 'status', op: 'in', value: [CUSTOMER] }] },
        },
        actions: [
          { name: 'setStatus', version: 1, args: { item_id: '@item', status_id: WAITING } },
        ],
      },
    },
  ]);
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Created automation Reopen on reply.',
  );
});

test('keyboard only: delete a rule', async ({ page }) => {
  const mutations = await fakeServer(page, { role: 'owner' });
  await openAutomations(page);
  await page.getByRole('button', { name: 'Options for Flag old work' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Delete automation ‘Flag old work’?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' }).last()).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 3, name: 'Flag old work' })).toHaveCount(0);
  expect(mutations.map((m) => m.name)).toEqual(['deleteAutomation']);
});

test('keyboard only: switch a rule off and on', async ({ page }) => {
  const mutations = await fakeServer(page, { role: 'admin' });
  await openAutomations(page);
  const reopen = page.getByRole('switch', { name: 'Reopen on reply' });
  await expect(reopen).toBeChecked();
  await reopen.focus();
  await page.keyboard.press('Space');
  await expect(reopen).not.toBeChecked();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Turned off Reopen on reply.');
  await expect(reopen).toBeFocused();
  await page.keyboard.press('Space');
  await expect(reopen).toBeChecked();
  expect(mutations.map((m) => m.args)).toEqual([
    { automation_id: AUTOMATIONS[0]!.id, fields: { enabled: false } },
    { automation_id: AUTOMATIONS[0]!.id, fields: { enabled: true } },
  ]);
});

test('turning on someone else’s failing rule makes it run for you', async ({ page }) => {
  const mutations = await fakeServer(page, { role: 'admin' });
  await openAutomations(page);
  const failing = page.locator('.rule', { hasText: 'Flag old work' });
  await expect(failing).toContainText('Runs for Petr');
  await failing.getByRole('button', { name: 'Turn on Flag old work' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Turned on Flag old work. It now runs for you.',
  );
  await expect(failing).toContainText('Runs for Jana');
  await expect(page.getByRole('switch', { name: 'Flag old work' })).toBeChecked();
  expect(mutations[0]!.args).toEqual({
    automation_id: AUTOMATIONS[1]!.id,
    fields: { enabled: true },
  });
});

test('keyboard only: take over a rule with Run as me', async ({ page }) => {
  const mutations = await fakeServer(page, { role: 'owner' });
  await openAutomations(page);
  await expect(page.getByRole('button', { name: 'Options for Reopen on reply' })).toBeVisible();
  await page.getByRole('button', { name: 'Options for Flag old work' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Run as me' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Flag old work now runs for you.',
  );
  expect(mutations[0]!.args).toEqual({ automation_id: AUTOMATIONS[1]!.id, fields: {} });
});

test('a server error about an action lands on its row', async ({ page }) => {
  await fakeServer(page, {
    role: 'admin',
    reject: { reason_key: 'automation.action_invalid', detail: '/actions/0/args/status_id' },
  });
  await openAutomations(page);
  await page.getByRole('button', { name: 'Options for Reopen on reply' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Reopen on reply' });
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  const kind = dialog.getByRole('combobox', { name: 'Action 1', exact: true });
  await expect(kind).toBeFocused();
  await expect(dialog.getByText("One of the automation's actions isn't valid here.")).toBeVisible();
});

for (const theme of THEMES) {
  test(`the automation editor has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page, { role: 'admin' });
    await openAutomations(page);
    await page.getByRole('button', { name: 'New automation' }).click();
    await page.getByRole('radio', { name: 'An item changes' }).check();
    await page.getByRole('button', { name: 'Add condition' }).click();
    await page.getByRole('button', { name: 'Add action' }).click();
    await expectNoAxeViolations(page);
  });
}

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
