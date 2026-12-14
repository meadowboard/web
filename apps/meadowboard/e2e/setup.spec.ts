import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const ME = { actor: JANA, scopes: [], role: 'owner' };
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
const SUPPORT = {
  id: 'core.support_desk',
  version: '1.0.0',
  name: 'Support desk',
  description: 'Tickets from customers, with response times.',
  questions: [
    {
      id: 'project_key',
      type: 'text',
      label: 'Project key',
      help: 'Two to ten capital letters or digits, starting with a letter.',
      required: true,
      default: 'SUP',
      pattern: '^[A-Z][A-Z0-9]{1,9}$',
    },
    { id: 'products', type: 'text_list', label: 'Products', required: false },
    {
      id: 'sla',
      type: 'boolean',
      label: 'Track response times?',
      required: true,
      default: true,
    },
  ],
  recommended_apps: [],
};
const SOFTWARE = {
  ...SUPPORT,
  id: 'core.software_team',
  name: 'Software team',
  description: 'Issues, cycles and releases.',
  questions: [SUPPORT.questions[0]!],
};
const SCHEMA = {
  kinds: [
    { kind: 'project', mutations: [{ name: 'createProject', reasons: [] }] },
    { kind: 'label', mutations: [{ name: 'createLabel', reasons: [] }] },
  ],
};

/** Renders project_key and one label per product; the key TAKEN is refused by the server. */
function render(answers: Record<string, unknown>) {
  const key = (answers.project_key as string | undefined) ?? 'SUP';
  const products = (answers.products as string[] | undefined) ?? [];
  return {
    playbook_id: SUPPORT.id,
    playbook_version: '1.0.0',
    title: 'Support desk setup',
    steps: [
      {
        name: 'createProject',
        version: 1,
        args: { project_id: { $new: 'p' }, key, name: 'Support' },
      },
      ...products.map((name, i) => ({
        name: 'createLabel',
        version: 1,
        args: { label_id: { $new: `l${i}` }, project_id: { $new: 'p' }, name },
      })),
    ],
  };
}

async function fakeServer(page: Page) {
  const mutations: { name: string; args: Record<string, unknown> }[] = [];
  let created: Record<string, unknown> | undefined;
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v1/playbooks')
      return route.fulfill(json(200, { playbooks: [SOFTWARE, SUPPORT] }));
    if (url.pathname === `/v1/playbooks/${SUPPORT.id}/render`) {
      const { answers } = route.request().postDataJSON() as { answers: Record<string, unknown> };
      if (answers.project_key === 'TAKEN')
        return route.fulfill(
          json(422, {
            reason_key: 'playbook.answers_invalid',
            title: 'A project already uses this key.',
            detail: '/answers/project_key',
          }),
        );
      return route.fulfill(json(200, render(answers)));
    }
    if (url.pathname === '/v1/mutations') {
      const body = route.request().postDataJSON() as (typeof mutations)[number];
      mutations.push(body);
      created = {
        id: body.args.change_set_id,
        title: body.args.title,
        rationale_md: null,
        author_actor_id: JANA.id,
        on_behalf_of_actor_id: null,
        status: 'open',
        steps: body.args.steps,
        aliases: {},
        source: body.args.source ?? null,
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
  return mutations;
}

test('without a server, says playbooks come from there instead of failing to load', async ({
  page,
}) => {
  await page.goto('/setup');
  await expect(page.getByRole('heading', { level: 1, name: 'Set up the workspace' })).toBeVisible();
  await expect(page.getByText('Playbooks come from the server.')).toBeVisible();
  await expect(page.getByText(/couldn’t be loaded/)).toHaveCount(0);
});

test('the settings navigation leads to setup', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/members');
  const nav = await settingsNav(page);
  await nav.getByRole('link', { name: 'Set up the workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Set up the workspace' })).toBeVisible();
});

test('keyboard only: draft a change set from a playbook', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto('/setup');
  const card = page.getByRole('link', { name: /Support desk/ });
  await expect(card).toContainText('3 questions');
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Support desk' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Adds 1 project.' })).toBeVisible();

  const products = page.getByRole('textbox', { name: 'Products' });
  await products.focus();
  await page.keyboard.type('Billing');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Accounts');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Products' }).getByRole('listitem')).toHaveCount(2);
  await expect(
    page.getByRole('status').filter({ hasText: 'Adds 1 project and 2 labels.' }),
  ).toBeVisible();

  const key = page.getByLabel('Project key (required)');
  await expect(key).toHaveValue('SUP');
  await key.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('TAKEN');

  await page.getByRole('button', { name: 'Preview changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(key).toBeFocused();
  await expect(page.getByText('A project already uses this key.')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('HELP');
  await page.getByRole('button', { name: 'Preview changes' }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { level: 1, name: 'Support desk setup' })).toBeVisible();
  expect(mutations).toHaveLength(1);
  expect(mutations[0]).toMatchObject({
    name: 'createChangeSet',
    args: { title: 'Support desk setup' },
  });
  expect((mutations[0]!.args.steps as unknown[]).length).toBe(3);
  expect(mutations[0]!.args.source).toMatchObject({
    playbook_id: SUPPORT.id,
    playbook_version: SUPPORT.version,
    answers: { project_key: 'HELP', products: ['Billing', 'Accounts'] },
  });
  await expect(page.getByText('Drafted from the Support desk playbook.')).toBeVisible();

  // Changing the answers starts from the ones the change set recorded.
  await page.getByRole('link', { name: 'Change answers' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Project key (required)')).toHaveValue('HELP');
  await expect(page.getByRole('list', { name: 'Products' }).getByRole('listitem')).toHaveCount(2);
});

test('an answer that does not fit is explained and focused', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/setup/playbooks/${SUPPORT.id}`);
  const key = page.getByLabel('Project key (required)');
  await key.fill('bad');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(key).toBeFocused();
  await expect(page.getByText('This doesn’t fit the format the question asks for.')).toBeVisible();
});

for (const theme of THEMES) {
  test(`setup has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/setup');
    await expect(page.getByRole('link', { name: /Support desk/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto(`/setup/playbooks/${SUPPORT.id}`);
    await page.getByRole('textbox', { name: 'Products' }).fill('Billing');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByLabel('Project key (required)').fill('bad');
    await page.getByRole('button', { name: 'Preview changes' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Fix the answers' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('setup is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  for (const path of ['/setup', `/setup/playbooks/${SUPPORT.id}`]) {
    await page.goto(`${path}?locale=en-XA`);
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    // Playbook names, descriptions and questions come from the server, in the caller's language.
    const fromServer = [SOFTWARE, SUPPORT].flatMap((p) => [
      p.name,
      p.description,
      ...p.questions.flatMap((q) => [q.label, q.help ?? '']),
    ]);
    const untranslated = await page.locator('main').evaluate((root, server) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.trim();
        const parent = node.parentElement;
        if (!text || parent?.closest('[translate="no"], script, style')) continue;
        if (server.includes(text)) continue;
        if (!/^⟦.*⟧$/su.test(text)) found.push(text);
      }
      return found;
    }, fromServer);
    expect(untranslated).toEqual([]);
  }
});
