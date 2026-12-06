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

async function fakeServer(page: Page, role: 'owner' | 'member') {
  let created: Record<string, unknown> | undefined;
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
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
    if (url.pathname === '/v1/mutations') {
      const body = route.request().postDataJSON() as { args: Record<string, unknown> };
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
}

const panel = (page: Page) => page.locator('[data-first-run]');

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
