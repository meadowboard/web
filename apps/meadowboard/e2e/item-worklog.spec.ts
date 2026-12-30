import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, showAllProperties, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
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
      title: 'Attach the signed contract',
      status_id: 's1',
      version: 1,
    },
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor, { id: 'a2', kind: 'human', display_name: 'Petr' }],
};

type Worklog = { id: string; actor_id: string; minutes: number; spent_on: string; note: string };

/** A fake server that keeps the item's worklogs, latest day first. */
async function fakeServer(page: Page) {
  const worklogs: Worklog[] = [
    {
      id: '0193f000-0000-7000-8000-000000000001',
      actor_id: 'a2',
      minutes: 45,
      spent_on: '2026-12-01',
      note: 'Read the draft',
    },
  ];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  const full = (worklog: Worklog) => ({
    ...worklog,
    item_id: 'i1',
    on_behalf_of_actor_id: null,
    created_at: `${worklog.spent_on}T10:00:00Z`,
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/items/i1/worklogs')
      return route.fulfill(
        json(200, {
          worklogs: worklogs.map(full),
          total_minutes: worklogs.reduce((sum, w) => sum + w.minutes, 0),
          next_cursor: null,
        }),
      );
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const mutation = route.request().postDataJSON() as {
        name: string;
        args: { worklog_id: string; minutes: number; spent_on: string; note?: string };
      };
      if (mutation.name === 'logWork')
        worklogs.unshift({
          id: mutation.args.worklog_id,
          actor_id: 'me',
          minutes: mutation.args.minutes,
          spent_on: mutation.args.spent_on,
          note: mutation.args.note ?? '',
        });
      if (mutation.name === 'deleteWorklog') {
        const at = worklogs.findIndex((w) => w.id === mutation.args.worklog_id);
        if (at >= 0) worklogs.splice(at, 1);
      }
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: log time on an item, then delete it', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  const worklog = page.getByRole('region', { name: /^Time logged/ });
  await expect(worklog.getByRole('heading', { level: 3 })).toHaveText('Time logged 45 min');
  await expect(worklog.getByRole('listitem')).toHaveCount(1);
  await expect(worklog.getByRole('button', { name: /^Delete/ })).toHaveCount(0);

  const toggle = worklog.getByRole('button', { name: 'Log time', expanded: false });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(worklog.getByRole('spinbutton', { name: 'Hours' })).toBeFocused();
  await page.keyboard.type('1');
  await page.keyboard.press('Tab');
  await expect(worklog.getByRole('spinbutton', { name: 'Minutes' })).toBeFocused();
  await page.keyboard.type('30');
  await worklog.getByRole('textbox', { name: 'Note' }).focus();
  await page.keyboard.type('Signed and filed');
  await page.keyboard.press('Tab');
  await expect(worklog.getByRole('button', { name: 'Save time' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Logged 1 hr 30 min');
  await expect(worklog.getByRole('heading', { level: 3 })).toHaveText('Time logged 2 hr 15 min');
  await expect(worklog.getByRole('listitem')).toHaveCount(2);
  await expect(worklog.getByRole('listitem').first()).toContainText('Signed and filed');
  await expect(worklog.getByRole('button', { name: 'Log time', expanded: false })).toBeFocused();

  await worklog.getByRole('button', { name: /^Delete 1 hr 30 min logged on/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Deleted 1 hr 30 min of logged time');
  await expect(worklog.getByRole('listitem')).toHaveCount(1);
  await expect(worklog.getByRole('heading', { level: 3 })).toBeFocused();
});

test('says what is wrong with the time spent', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  const worklog = page.getByRole('region', { name: /^Time logged/ });
  await worklog.getByRole('button', { name: 'Log time', expanded: false }).click();
  await worklog.getByRole('spinbutton', { name: 'Hours' }).fill('25');
  await worklog.getByRole('button', { name: 'Save time' }).click();
  const hours = worklog.getByRole('spinbutton', { name: 'Hours' });
  await expect(hours).toBeFocused();
  await expect(hours).toHaveAttribute('aria-invalid', 'true');
  await expect(hours).toHaveAccessibleDescription('One entry can be at most 24 hours.');
});

for (const theme of THEMES) {
  test(`time logged has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/items/i1');
    await showAllProperties(page);
    const worklog = page.getByRole('region', { name: /^Time logged/ });
    await worklog.getByRole('button', { name: 'Log time', expanded: false }).click();
    await expect(worklog.getByRole('spinbutton', { name: 'Hours' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
