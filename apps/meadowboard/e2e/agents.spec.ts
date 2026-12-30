import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES, sidebar } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'member',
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
const MEMBERS = [{ actor: ME.actor, role: 'member', joined_at: '2026-10-01T08:00:00Z' }];
const TRIAGE = {
  actor: { id: '01938a00-0000-7000-8000-0000000000g1', kind: 'agent', display_name: 'Triage bot' },
  status: 'active',
  details: {
    owner_actor_id: ME.actor.id,
    description: 'Sorts new bug reports',
    autonomy_level: 'auto_low_risk',
    granted_scopes: ['items:read', 'comments:write'],
    model_hint: null,
  },
  client_id: '01938a00-0000-7000-8000-0000000000c1',
};

const PROPOSALS = [
  {
    id: '01938a00-0000-7000-8000-0000000000f1',
    item_id: null,
    proposer_actor_id: TRIAGE.actor.id,
    on_behalf_of_actor_id: ME.actor.id,
    mutation: { name: 'createItem', version: 1, args: { project_id: 'p1', title: 'Add tests' } },
    rationale_md: 'Nobody covers this yet.',
    status: 'open',
    created_at: '2026-12-01T08:00:00Z',
  },
];

type Mutation = { name: string; args: Record<string, unknown> };

/** A fake server where Jana, a member, owns one agent. */
async function fakeServer(page: Page) {
  const mutations: Mutation[] = [];
  const secrets: { path: string; body: unknown }[] = [];
  const agents: unknown[] = [TRIAGE];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/client-secret')) {
      secrets.push({ path: url.pathname, body: route.request().postDataJSON() });
      return route.fulfill(
        json(201, {
          client_id: '01938a00-0000-7000-8000-0000000000c2',
          client_secret: 'mbcs_example_secret',
        }),
      );
    }
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/members':
        return route.fulfill(json(200, { members: MEMBERS, next_cursor: null }));
      case '/v1/agents':
        return route.fulfill(json(200, { agents, next_cursor: null }));
      case `/v1/agents/${TRIAGE.actor.id}`:
        return route.fulfill(json(200, TRIAGE));
      case '/v1/proposals':
        return route.fulfill(json(200, { proposals: PROPOSALS, next_cursor: null }));
      case `/v1/agents/${TRIAGE.actor.id}/stats`:
        return route.fulfill(
          json(200, {
            agent_id: TRIAGE.actor.id,
            since: '2026-11-05T00:00:00Z',
            until: '2026-12-05T00:00:00Z',
            proposals: { open: 1, approved: 6, rejected: 2, conflict: 0, superseded: 0 },
            approval_rate: 0.75,
            mutations_applied: 4,
            median_review_seconds: 1800,
          }),
        );
      case '/v1/mutations': {
        const body = route.request().postDataJSON() as Mutation;
        mutations.push({ name: body.name, args: body.args });
        if (body.name === 'createAgent')
          agents.push({
            ...TRIAGE,
            actor: {
              ...TRIAGE.actor,
              id: body.args.agent_id,
              display_name: body.args.display_name,
            },
            client_id: null,
          });
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      }
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return { mutations, secrets };
}

async function openAgents(page: Page) {
  await page.goto('/agents');
  await expect(page.getByRole('heading', { level: 1, name: 'Agents' })).toBeVisible();
  await expect(page.getByText('Sorts new bug reports')).toBeVisible();
}

test('the sidebar leads to agents', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects');
  await (await sidebar(page)).getByRole('link', { name: 'Settings', exact: true }).click();
  await (await settingsNav(page)).getByRole('link', { name: 'Agents' }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await expect(page.getByText('Sorts new bug reports')).toBeVisible();
});

test('keyboard only: copy the MCP server address', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeServer(page);
  await openAgents(page);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Connect an AI assistant' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Copy the MCP server address' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Copied the MCP server address.');
  const origin = new URL(page.url()).origin;
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/mcp`);
});

test('keyboard only: register an agent and copy its secret', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { mutations, secrets } = await fakeServer(page);
  await openAgents(page);
  await page.getByLabel('Name', { exact: true }).focus();
  await page.keyboard.type('Docs helper');
  // Members can't give an agent full autonomy or confidential access.
  await expect(page.getByRole('radio', { name: /Apply everything/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /confidential/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Write comments' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Register agent' }).focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Credentials for Docs helper' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('mbcs_example_secret')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused();
  expect(mutations.at(-1)).toMatchObject({
    name: 'createAgent',
    args: {
      display_name: 'Docs helper',
      autonomy_level: 'propose',
      granted_scopes: [
        'items:read',
        'items:propose',
        'comments:read',
        'comments:write',
        'projects:read',
      ],
    },
  });
  expect(secrets).toHaveLength(1);

  await dialog.getByRole('button', { name: 'Copy the client secret' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Copied the Client secret.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('mbcs_example_secret');
  await dialog.getByRole('button', { name: 'Done' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('mbcs_example_secret')).toHaveCount(0);
});

test('keyboard only: replace credentials and disable an agent', async ({ page }) => {
  const { mutations, secrets } = await fakeServer(page);
  await openAgents(page);
  await page.getByRole('button', { name: 'New credentials for Triage bot' }).focus();
  await page.keyboard.press('Enter');
  const replace = page.getByRole('dialog', { name: 'Replace the credentials of Triage bot?' });
  await expect(replace.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await replace.getByRole('checkbox', { name: 'Also end the tokens it already has' }).focus();
  await page.keyboard.press('Space');
  await replace.getByRole('button', { name: 'Replace credentials' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Credentials for Triage bot' })).toBeVisible();
  expect(secrets.at(-1)).toEqual({
    path: `/v1/agents/${TRIAGE.actor.id}/client-secret`,
    body: { revoke_tokens: true },
  });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Disable Triage bot' }).focus();
  await page.keyboard.press('Enter');
  const disable = page.getByRole('dialog', { name: 'Disable Triage bot?' });
  await expect(disable.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(disable.getByRole('button', { name: 'Disable agent' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '1 agent' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Enable Triage bot' })).toBeVisible();
  expect(mutations.at(-1)).toEqual({ name: 'disableAgent', args: { agent_id: TRIAGE.actor.id } });
});

test('keyboard only: pause an agent and resume it', async ({ page }) => {
  const { mutations } = await fakeServer(page);
  await openAgents(page);
  await page.getByRole('button', { name: 'Pause Triage bot' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Resume Triage bot' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Paused Triage bot. Its changes are refused until you resume it.',
  );
  expect(mutations.at(-1)).toEqual({ name: 'pauseAgent', args: { agent_id: TRIAGE.actor.id } });
  await expectNoAxeViolations(page);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Pause Triage bot' })).toBeFocused();
  expect(mutations.at(-1)).toEqual({ name: 'resumeAgent', args: { agent_id: TRIAGE.actor.id } });
});

test('keyboard only: edit an agent', async ({ page }) => {
  const { mutations } = await fakeServer(page);
  await openAgents(page);
  await page.getByRole('button', { name: 'Edit Triage bot' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Triage bot' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: /Apply low-risk changes/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('radio', { name: /Propose everything/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Save changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Owner: Jana. Propose everything')).toBeVisible();
  expect(mutations.at(-1)).toEqual({
    name: 'updateAgent',
    args: { agent_id: TRIAGE.actor.id, fields: { autonomy_level: 'propose' } },
  });
});

for (const theme of THEMES) {
  test(`agents have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openAgents(page);
    await expect(
      page.getByText('Last 30 days: 9 proposals, 4 changes applied directly.'),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'New credentials for Triage bot' }).click();
    await page.getByRole('button', { name: 'Replace credentials' }).click();
    await expect(page.getByRole('dialog', { name: 'Credentials for Triage bot' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Edit Triage bot' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit Triage bot' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('agents are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/agents?locale=en-XA');
  await expect(page.getByText('Sorts new bug reports')).toBeVisible();
  // The statistics load after the list.
  await expect(page.getByText(/75\s?%/)).toBeVisible();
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

test('keyboard only: the page of an agent says who it acts for and what waits for review', async ({
  page,
}) => {
  await fakeServer(page);
  await page.route('**/v1/sync/snapshot**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...SNAPSHOT, actors: [ME.actor, TRIAGE.actor] }),
    }),
  );
  await page.goto(`/team/${TRIAGE.actor.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Triage bot' })).toBeVisible();
  const about = page.getByRole('region', { name: 'About this agent' });
  await expect(about).toContainText('Sorts new bug reports');
  await expect(about.getByRole('definition').nth(0)).toHaveText('Active');
  await expect(about.getByRole('definition').nth(1)).toHaveText('Jana');
  await expect(about).toContainText('Apply low-risk changes');
  await expect(about.getByRole('definition').nth(3)).toHaveText(/See items/);
  await expectNoAxeViolations(page);
  const waiting = about.getByRole('link', { name: '1 proposal waiting' });
  await waiting.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/inbox\\?agent=${TRIAGE.actor.id}$`));
});

test('the page of a paused agent says since when', async ({ page }) => {
  await fakeServer(page);
  await page.route('**/v1/sync/snapshot**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...SNAPSHOT, actors: [ME.actor, TRIAGE.actor] }),
    }),
  );
  await page.route(`**/v1/agents/${TRIAGE.actor.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...TRIAGE, paused_at: '2026-12-20T10:00:00Z' }),
    }),
  );
  await page.goto(`/team/${TRIAGE.actor.id}`);
  const about = page.getByRole('region', { name: 'About this agent' });
  await expect(about.getByRole('definition').nth(0)).toContainText(/^Paused since Dec 20, 2026/);
  await expect(about.getByRole('definition').nth(0)).toContainText(
    'Its changes are refused until someone resumes it.',
  );
  await expectNoAxeViolations(page);
});
