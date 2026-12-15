import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, showAllProperties, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const ADA = { id: 'a2', kind: 'human', display_name: 'Ada' };
const OPTIONS = [
  { id: 'o1', name: 'Low', color: 'gray' },
  { id: 'o2', name: 'High', color: 'red' },
];
let position = 0;
const field = (key: string, name: string, type: string, options: unknown[] = []) => ({
  id: `f-${key}`,
  project_id: null,
  key,
  name,
  type,
  options,
  position: (position += 10),
  archived_at: null,
  version: 1,
});
const FIELDS = [
  field('severity', 'Severity', 'select', OPTIONS),
  field('budget', 'Budget', 'number'),
  field('urgent', 'Urgent', 'checkbox'),
  field('owner', 'Owner', 'actor'),
  field('tags', 'Tags', 'multi_select', OPTIONS),
  field('notes', 'Notes', 'text'),
];
const SNAPSHOT = {
  seq: 1,
  projects: [{ id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null }],
  statuses: [
    {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  ],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [
    {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Leaking tap',
      status_id: 's1',
      custom_fields: { workspace: { notes: 'Call the plumber' } },
      version: 1,
    },
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor, ADA],
  fields: FIELDS,
};

async function fakeServer(page: Page) {
  const mutations: { name: string; args: Record<string, unknown> }[] = [];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  // Item edits go over the stream; answer each as applied.
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.onMessage((data) => {
      const message = JSON.parse(String(data)) as {
        type: string;
        mutation?: { client_mutation_id: string; name: string; args: Record<string, unknown> };
      };
      if (message.type !== 'mutation' || !message.mutation) return;
      mutations.push(message.mutation);
      socket.send(
        JSON.stringify({
          type: 'result',
          client_mutation_id: message.mutation.client_mutation_id,
          result: { status: 'applied', seq: mutations.length + 1 },
        }),
      );
    });
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

const fieldValues = (mutations: { name: string; args: Record<string, unknown> }[]) =>
  mutations
    .filter((m) => m.name === 'setCustomFieldValue')
    .map((m) => [m.args.app, m.args.key, m.args.value]);

test('keyboard only: set and clear field values on an item', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Call the plumber');

  const severity = page.getByRole('combobox', { name: 'Severity' });
  await severity.focus();
  await severity.selectOption('High');
  const budget = page.getByRole('textbox', { name: 'Budget' });
  await budget.focus();
  await page.keyboard.type('1200');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: 'Urgent' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.getByRole('combobox', { name: 'Owner' }).selectOption('Ada');
  const tags = page.getByRole('group', { name: 'Tags' });
  await tags.getByRole('checkbox', { name: 'Low' }).focus();
  await page.keyboard.press('Space');
  await severity.focus();
  await severity.selectOption('Not set');

  await expect
    .poll(() => fieldValues(mutations))
    .toEqual([
      ['workspace', 'severity', 'o2'],
      ['workspace', 'budget', 1200],
      ['workspace', 'urgent', true],
      ['workspace', 'owner', 'a2'],
      ['workspace', 'tags', ['o1']],
      ['workspace', 'severity', null],
    ]);
  await expect(page.getByRole('status')).toHaveText('Severity cleared.');
});

test('a number field explains what it needs', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  const budget = page.getByRole('textbox', { name: 'Budget' });
  await budget.fill('lots');
  await budget.press('Tab');
  await expect(budget).toHaveAttribute('aria-invalid', 'true');
  await expect(budget).toHaveAccessibleDescription('Enter a number.');
  await expect(budget).toHaveValue('lots');
});

for (const theme of THEMES) {
  test(`field values have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await showAllProperties(page);
    await expect(page.getByRole('combobox', { name: 'Severity' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
