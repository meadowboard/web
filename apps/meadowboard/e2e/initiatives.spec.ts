import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, sidebar, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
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
  actors: [ME.actor, { id: 'a2', kind: 'human', display_name: 'Petr' }],
};

type Initiative = {
  id: string;
  name: string;
  status: string;
  lead_actor_id: string | null;
  target_on: string | null;
  project_ids: string[];
};

/** A fake server that keeps the workspace's initiatives. */
async function fakeServer(page: Page) {
  const initiatives: Initiative[] = [
    {
      id: '0193f000-0000-7000-8000-000000000001',
      name: 'Launch in Germany',
      status: 'active',
      lead_actor_id: 'a2',
      target_on: '2027-03-31',
      project_ids: ['p1'],
    },
  ];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  const full = (initiative: Initiative) => ({
    ...initiative,
    description_md: '',
    version: 1,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(
        json(200, {
          projects: PROJECTS,
          latest_updates: [{ project_id: 'p1', health: 'at_risk' }],
          next_cursor: null,
        }),
      );
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/initiatives')
      return route.fulfill(json(200, { initiatives: initiatives.map(full) }));
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as {
        name: string;
        args: {
          initiative_id: string;
          name: string;
          status: string;
          lead_actor_id?: string;
          project_id: string;
          fields: Partial<Initiative>;
        };
      };
      const target = initiatives.find((i) => i.id === mutation.args.initiative_id);
      if (mutation.name === 'updateInitiative' && target)
        Object.assign(target, mutation.args.fields);
      if (mutation.name === 'addInitiativeProject' && target)
        target.project_ids.push(mutation.args.project_id);
      if (mutation.name === 'removeInitiativeProject' && target)
        target.project_ids = target.project_ids.filter((p) => p !== mutation.args.project_id);
      if (mutation.name === 'deleteInitiative' && target)
        initiatives.splice(initiatives.indexOf(target), 1);
      if (mutation.name === 'createInitiative')
        initiatives.push({
          id: mutation.args.initiative_id,
          name: mutation.args.name,
          status: mutation.args.status,
          lead_actor_id: mutation.args.lead_actor_id ?? null,
          target_on: null,
          project_ids: [],
        });
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: open initiatives from the sidebar and create one', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/');
  await (await sidebar(page)).getByRole('link', { name: 'Initiatives' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible();
  const active = page.getByRole('region', { name: /^Active/ });
  await expect(active.getByRole('listitem')).toHaveCount(1);
  await expect(active.getByRole('listitem')).toContainText('At risk');
  await expect(active.getByRole('listitem')).toContainText('Led by Petr');

  await page.getByRole('button', { name: 'New initiative' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New initiative' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Mobile apps');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Description' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('combobox', { name: 'Status' })).toBeFocused();
  await dialog.getByRole('combobox', { name: 'Status' }).selectOption('Active');
  await dialog.getByRole('combobox', { name: 'Lead' }).selectOption('Jana');
  await dialog.getByRole('button', { name: 'Create initiative' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Created the initiative Mobile apps.');
  await expect(page.getByRole('heading', { level: 1, name: 'Mobile apps' })).toBeVisible();
  await expect(page).toHaveURL(/\/initiatives\/[0-9a-f-]{36}$/);
});

test('refuses a name another initiative has', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/initiatives');
  await page.getByRole('button', { name: 'New initiative' }).click();
  const dialog = page.getByRole('dialog', { name: 'New initiative' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('launch in germany');
  await dialog.getByRole('button', { name: 'Create initiative' }).click();
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
});

test('keyboard only: edit an initiative, add and remove projects, then delete it', async ({
  page,
}) => {
  await fakeServer(page);
  await page.goto('/initiatives');
  await page.getByRole('link', { name: 'Launch in Germany' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Launch in Germany' })).toBeVisible();
  const projects = page.getByRole('main').getByRole('region', { name: 'Projects' });
  await expect(projects.getByRole('listitem')).toHaveCount(1);
  await expect(projects.getByRole('listitem')).toContainText('At risk');

  await page.getByRole('button', { name: 'Edit' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Launch in DACH');
  await page.getByRole('combobox', { name: 'Status' }).selectOption('Completed');
  await page.getByRole('button', { name: 'Save initiative' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Launch in DACH' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Saved the initiative Launch in DACH.');
  await expect(page.getByRole('button', { name: 'Edit' })).toBeFocused();

  await projects.getByRole('button', { name: 'Remove Website from the initiative' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Removed Website.');
  await expect(projects.getByRole('listitem')).toHaveCount(0);
  await expect(projects.getByRole('combobox', { name: 'Project' })).toBeFocused();
  await projects.getByRole('combobox', { name: 'Project' }).selectOption('Website');
  await projects.getByRole('button', { name: 'Add project' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Added Website.');
  await expect(projects.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Delete', exact: true }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete Launch in DACH?' });
  await expect(dialog.getByRole('button', { name: 'Keep initiative' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible();
  await expect(page.getByText('No initiatives yet')).toBeVisible();
});

for (const theme of THEMES) {
  test(`an initiative's page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/initiatives/0193f000-0000-7000-8000-000000000001');
    await expect(page.getByRole('main').getByRole('region', { name: 'Projects' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

for (const theme of THEMES) {
  test(`initiatives have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/initiatives');
    await expect(page.getByRole('region', { name: /^Active/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'New initiative' }).click();
    await expect(page.getByRole('dialog', { name: 'New initiative' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
