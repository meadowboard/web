import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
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
  actors: [JANA],
};
const PLAYBOOKS = [
  {
    id: 'core.software_team',
    version: '1.0.0',
    name: 'Software team',
    description: 'Issues, cycles and releases.',
    questions: [],
    recommended_apps: [],
  },
  {
    id: 'core.support_desk',
    version: '1.0.0',
    name: 'Support desk',
    description: 'Tickets from customers, with response times.',
    questions: [],
    recommended_apps: [],
  },
];
const SCHEMA = {
  kinds: [{ kind: 'project', mutations: [{ name: 'createProject', reasons: [] }] }],
};

const CHAT = {
  role: 'chat',
  kind: 'anthropic',
  base_url: 'https://models.example.com/v1',
  model: 'big-model',
  has_api_key: true,
  updated_at: '2026-12-01T08:00:00Z',
};

const SETTINGS = {
  default_locale: 'en',
  timezone: 'UTC',
  week_starts_on: 'monday',
  version: 1,
  updated_at: '2026-12-01T08:00:00Z',
};
/** The settings changes the client sent, across a test. */
let named: unknown[] = [];
test.beforeEach(() => {
  named = [];
});

async function fakeServer(page: Page, role: 'owner' | 'member', chat: unknown = null) {
  const asked: unknown[] = [];
  let created: Record<string, unknown> | undefined;
  let workspaceName: string | null = null;
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v1/model-providers')
      return route.fulfill(json(200, { chat, embeddings: null }));
    if (url.pathname === '/v1/assistant/setup') {
      asked.push(route.request().postDataJSON());
      return route.fulfill(
        json(200, {
          message: { role: 'assistant', content: 'I drafted a support desk.' },
          change_set_id: null,
          tool_calls: 1,
          truncated: false,
        }),
      );
    }
    if (url.pathname === '/v1/playbooks') return route.fulfill(json(200, { playbooks: PLAYBOOKS }));
    if (url.pathname.endsWith('/render'))
      return route.fulfill(
        json(200, {
          playbook_id: 'core.support_desk',
          playbook_version: '1.0.0',
          title: 'Support desk setup',
          steps: [
            {
              name: 'createProject',
              version: 1,
              args: { project_id: { $new: 'p' }, key: 'SUP', name: 'Support' },
            },
          ],
        }),
      );
    if (url.pathname === '/v1/config')
      return route.fulfill(
        json(200, {
          config_version: 1,
          settings: { ...SETTINGS, name: workspaceName },
          projects: [],
          teams: [],
          views: [],
          fields: [],
          automations: [],
          apps: [],
        }),
      );
    if (url.pathname === '/v1/mutations') {
      const body = route.request().postDataJSON() as {
        name: string;
        args: Record<string, unknown>;
      };
      if (body.name === 'updateWorkspaceSettings') {
        named.push(body.args);
        workspaceName = (body.args.fields as { name: string }).name;
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      }
      created = {
        id: body.args.change_set_id,
        title: body.args.title,
        rationale_md: null,
        author_actor_id: JANA.id,
        on_behalf_of_actor_id: null,
        status: 'open',
        steps: body.args.steps,
        aliases: {},
        applied_by_actor_id: null,
        applied_at: null,
        applied_config_version: null,
        reverts_change_set_id: null,
        inverse_steps: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        version: 1,
      };
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    if (created && url.pathname === `/v1/change-sets/${String(created.id)}`)
      return route.fulfill(json(200, created));
    if (url.pathname === '/v1/change-sets')
      return route.fulfill(json(200, { change_sets: [], next_cursor: null }));
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, { actor: JANA, scopes: [], role }));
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
  return asked;
}

const panel = (page: Page) => page.locator('[data-first-run]');

test('keyboard only: an owner names the new workspace first', async ({ page }) => {
  await fakeServer(page, 'owner');
  await page.goto('/projects');
  const name = panel(page).getByRole('textbox', { name: 'What do you call this workspace?' });
  await expect(name).toBeVisible();
  await expect(page.locator('[data-workspace-name]')).toHaveText(new URL(page.url()).host);
  await name.focus();
  await page.keyboard.type('  Acme support ');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('The workspace is now called Acme support.');
  expect(named).toEqual([{ fields: { name: 'Acme support' } }]);
  await expect(page.locator('[data-workspace-name]')).toHaveText('Acme support');
  await expect(page).toHaveTitle('Projects · Acme support');
  await expect(name).toHaveCount(0);
});

test('members are not asked for the workspace name', async ({ page }) => {
  await fakeServer(page, 'member');
  await page.goto('/projects');
  await expect(panel(page).getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await expect(panel(page).getByRole('textbox')).toHaveCount(0);
});

test('keyboard only: a new workspace starts from a playbook', async ({ page }) => {
  await fakeServer(page, 'owner');
  await page.goto('/projects');
  await expect(panel(page).getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  const card = panel(page).getByRole('link', { name: /Support desk/ });
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Support desk' })).toBeVisible();
  await page.getByRole('button', { name: 'Preview changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Support desk setup' })).toBeVisible();
});

test('keyboard only: with a chat model, describe the team and the assistant takes it from there', async ({
  page,
}) => {
  const asked = await fakeServer(page, 'owner', CHAT);
  await page.goto('/projects');
  const field = panel(page).getByRole('textbox', { name: 'How does your team work?' });
  await expect(panel(page)).toContainText('Sent to big-model at models.example.com');
  await field.focus();
  await page.keyboard.type('We are a support team of five.');
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: 'Start setup' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up with the assistant' }),
  ).toBeVisible();
  await expect(page.getByRole('log')).toContainText('I drafted a support desk.');
  expect(asked).toMatchObject([
    { messages: [{ role: 'user', content: 'We are a support team of five.' }] },
  ]);
});

test('without a chat model, the first run links to adding one', async ({ page }) => {
  await fakeServer(page, 'owner');
  await page.goto('/projects');
  await expect(
    panel(page).getByRole('link', { name: 'Add a chat model to set up by describing your work' }),
  ).toHaveAttribute('href', '/models');
  await expect(panel(page).getByRole('textbox', { name: 'How does your team work?' })).toHaveCount(
    0,
  );
});

test('the first run with a chat model has no axe violations', async ({ page }) => {
  await fakeServer(page, 'owner', CHAT);
  await page.goto('/projects');
  await expect(
    panel(page).getByRole('textbox', { name: 'How does your team work?' }),
  ).toBeVisible();
  await expectNoAxeViolations(page);
});

test('members can draft a setup for review', async ({ page }) => {
  await fakeServer(page, 'member');
  await page.goto('/');
  await expect(panel(page).getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await panel(page).getByRole('link', { name: 'Draft a setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Set up the workspace' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the first run has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page, 'owner');
    await page.goto('/projects');
    await expect(panel(page).getByRole('link', { name: /Software team/ })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('the first run is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page, 'owner');
  await page.goto('/projects?locale=en-XA');
  await expect(panel(page).getByRole('link', { name: /Software team/ })).toBeVisible();
  const fromServer = PLAYBOOKS.flatMap((p) => [p.name, p.description]);
  const untranslated = await panel(page).evaluate((root, server) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"]') || server.includes(text))
        continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  }, fromServer);
  expect(untranslated).toEqual([]);
});
